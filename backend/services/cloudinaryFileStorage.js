import { randomUUID } from 'node:crypto';
import path from 'node:path';
import CloudinaryFileCleanup from '../models/CloudinaryFileCleanup.js';
import { getCloudinary } from '../config/cloudinary.js';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const RETRY_COUNT = 3;
const DOWNLOAD_TTL_SECONDS = 5 * 60;
const formatByContentType = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

let testAdapter = null;

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const withRetry = async (operation, retries = RETRY_COUNT) => {
  let lastError;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (error.statusCode && error.statusCode < 500) throw error;
      if (attempt + 1 < retries) await delay(100 * (2 ** attempt));
    }
  }
  const failure = new Error('Cloudinary file storage operation failed.');
  failure.statusCode = lastError?.statusCode || 502;
  failure.cause = lastError;
  throw failure;
};

const cloudinaryClient = () => testAdapter?.client || getCloudinary();
const fetchFile = (...args) => (testAdapter?.fetch || globalThis.fetch)(...args);

const safeFileName = (fileName) => path.basename(String(fileName || 'file'))
  .replace(/[^\w.-]/g, '_')
  .slice(0, 150) || 'file';

const fileResourceType = (contentType) => (contentType.startsWith('image/') ? 'image' : 'raw');

export const setCloudinaryTestAdapter = (adapter) => {
  testAdapter = adapter;
};

export const resetCloudinaryTestAdapter = () => {
  testAdapter = null;
};

export const uploadCloudinaryFile = async (file, { folder, publicId = randomUUID() }) => {
  if (!file?.buffer?.length || file.size > MAX_FILE_SIZE || file.buffer.length > MAX_FILE_SIZE) {
    const error = new Error('The uploaded file is empty or exceeds the 5 MB limit.');
    error.statusCode = 400;
    throw error;
  }
  const resourceType = fileResourceType(file.mimetype);
  const fileName = safeFileName(file.originalname);
  const client = cloudinaryClient();

  const result = await withRetry(() => new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream({
      folder,
      public_id: publicId,
      resource_type: resourceType,
      type: 'authenticated',
      overwrite: true,
      unique_filename: false,
      filename_override: fileName,
      invalidate: true,
    }, (error, uploaded) => {
      if (error || !uploaded?.public_id || !uploaded?.secure_url) {
        reject(new Error('Cloudinary did not confirm the uploaded file.'));
        return;
      }
      resolve(uploaded);
    });
    stream.end(file.buffer);
  }));

  return {
    url: result.secure_url,
    publicId: result.public_id,
    resourceType: result.resource_type || resourceType,
    fileName,
    contentType: file.mimetype,
    size: result.bytes || file.size,
    uploadedAt: new Date(),
  };
};

const formatForFile = (file) => (
  formatByContentType[file.contentType]
  || path.extname(file.fileName || '').slice(1).toLowerCase()
);

const signedDownloadUrl = (file, attachment) => {
  const format = formatForFile(file);
  if (!format) {
    const error = new Error('The stored file type is not supported.');
    error.statusCode = 415;
    throw error;
  }
  return cloudinaryClient().utils.private_download_url(file.publicId, format, {
    resource_type: file.resourceType,
    type: 'authenticated',
    attachment,
    expires_at: Math.floor(Date.now() / 1000) + DOWNLOAD_TTL_SECONDS,
  });
};

export const downloadCloudinaryFile = async (file, { attachment = true } = {}) => {
  if (!file?.publicId || !file?.resourceType) {
    const error = new Error('File not found.');
    error.statusCode = 404;
    throw error;
  }
  const result = await withRetry(async () => {
    const response = await fetchFile(signedDownloadUrl(file, attachment));
    if (!response.ok) {
      const error = new Error(response.status === 404 ? 'File not found in Cloudinary.' : 'Cloudinary could not return the file.');
      error.statusCode = response.status === 404 ? 404 : 502;
      throw error;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_FILE_SIZE || (file.size && bytes.length !== file.size)) {
      const error = new Error('The file returned by Cloudinary failed integrity validation.');
      error.statusCode = 502;
      throw error;
    }
    return bytes;
  });
  return result;
};

const deleteCloudinaryFile = async ({ publicId, resourceType }) => {
  const result = await withRetry(() => cloudinaryClient().uploader.destroy(publicId, {
    resource_type: resourceType,
    type: 'authenticated',
    invalidate: true,
  }));
  const deleted = result?.deleted?.[publicId];
  if (!['ok', 'not found'].includes(result?.result) && deleted !== 'deleted' && deleted !== 'not_found') {
    throw new Error('Cloudinary did not confirm file deletion.');
  }
};

export const deleteCloudinaryFileOrQueue = async (file) => {
  if (!file?.publicId || !['image', 'raw'].includes(file.resourceType)) return { deleted: true, queued: false };
  try {
    await deleteCloudinaryFile(file);
    await CloudinaryFileCleanup.deleteOne({ publicId: file.publicId, resourceType: file.resourceType });
    return { deleted: true, queued: false };
  } catch {
    await CloudinaryFileCleanup.updateOne(
      { publicId: file.publicId, resourceType: file.resourceType },
      {
        $setOnInsert: {
          publicId: file.publicId,
          resourceType: file.resourceType,
          attempts: 0,
          nextAttemptAt: new Date(Date.now() + 1000),
          lastError: 'Cloudinary deletion failed; retry scheduled.',
        },
      },
      { upsert: true }
    );
    return { deleted: false, queued: true };
  }
};

export const retryPendingCloudinaryDeletes = async (limit = 20) => {
  const pending = await CloudinaryFileCleanup.find({ nextAttemptAt: { $lte: new Date() } })
    .sort({ nextAttemptAt: 1 })
    .limit(limit)
    .lean();
  for (const item of pending) {
    try {
      await deleteCloudinaryFile(item);
      await CloudinaryFileCleanup.deleteOne({ _id: item._id });
    } catch {
      const attempts = item.attempts + 1;
      const backoffSeconds = Math.min(60 * (2 ** Math.min(attempts, 6)), 3600);
      await CloudinaryFileCleanup.updateOne(
        { _id: item._id },
        {
          $set: {
            attempts,
            nextAttemptAt: new Date(Date.now() + backoffSeconds * 1000),
            lastError: 'Cloudinary deletion failed; retry scheduled.',
          },
        }
      );
    }
  }
  return pending.length;
};

export const startCloudinaryCleanupWorker = (intervalMs = 60 * 1000) => {
  const timer = setInterval(() => {
    retryPendingCloudinaryDeletes().catch(() => {
      process.stderr.write('Cloudinary cleanup retry failed.\n');
    });
  }, intervalMs);
  timer.unref();
  return timer;
};
