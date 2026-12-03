import '../config/loadEnv.js';
import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Claim from '../models/Claim.js';
import Employee from '../models/Employee.js';
import { deleteCloudinaryFileOrQueue, uploadCloudinaryFile } from '../services/cloudinaryFileStorage.js';

const apply = process.argv.includes('--apply');
let migrated = 0;
let skipped = 0;
let employeeFilesMigrated = 0;
let employeeFilesSkipped = 0;

const dataUriFile = (value) => {
  const match = /^data:(application\/pdf|image\/jpeg|image\/png);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(String(value || ''));
  if (!match) return null;
  const buffer = Buffer.from(match[2], 'base64');
  const contentType = match[1].toLowerCase();
  const signatureValid = contentType === 'application/pdf'
    ? buffer.subarray(0, 5).toString() === '%PDF-'
    : contentType === 'image/png'
      ? buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!buffer.length || buffer.length > 5 * 1024 * 1024 || !signatureValid) return null;
  const extension = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[contentType];
  return { buffer, contentType, fileName: `legacy-employee-file.${extension}` };
};

const getBuffer = (value) => {
  if (Buffer.isBuffer(value)) return value;
  if (value?.buffer && Number.isInteger(value.position)) {
    return Buffer.from(value.buffer.subarray(0, value.position));
  }
  if (value?.buffer) return Buffer.from(value.buffer);
  if (typeof value?.value === 'function') return Buffer.from(value.value(true));
  return null;
};

const run = async () => {
  await connectDB();
  const claimFilter = { 'receipt.data': { $exists: true } };
  const employeeFilter = {
    $or: [
      { photoUrl: /^data:/i },
      { documents: { $elemMatch: { $regex: /^data:/i } } },
    ],
  };
  const [claimCount, employeeCount] = await Promise.all([
    Claim.collection.countDocuments(claimFilter),
    Employee.collection.countDocuments(employeeFilter),
  ]);
  if (!apply) {
    process.stdout.write(`Dry run: ${claimCount} legacy claim receipt(s) and ${employeeCount} employee record(s) contain Base64 file content. Use --apply to migrate them.\n`);
    return;
  }

  const cursor = Claim.collection.find(claimFilter);
  for await (const document of cursor) {
    const bytes = getBuffer(document.receipt?.data);
    if (!bytes?.length) {
      skipped += 1;
      process.stderr.write(`Skipped claim ${document._id}: receipt content is unavailable.\n`);
      continue;
    }
    const fileName = String(document.receipt.fileName || 'claim-receipt').replace(/[^\w.-]/g, '_').slice(0, 150);
    const contentType = document.receipt.contentType;
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(contentType) || bytes.length > 5 * 1024 * 1024) {
      skipped += 1;
      process.stderr.write(`Skipped claim ${document._id}: receipt type or size is unsupported.\n`);
      continue;
    }

    const uploaded = await uploadCloudinaryFile({
      buffer: bytes,
      size: bytes.length,
      originalname: fileName,
      mimetype: contentType,
    }, {
      folder: 'hrms/claims/receipts',
      publicId: `legacy-${document._id}`,
    });

    const update = await Claim.collection.updateOne(
      { _id: document._id, 'receipt.data': document.receipt.data },
      {
        $set: {
          'receipt.fileName': uploaded.fileName,
          'receipt.contentType': uploaded.contentType,
          'receipt.size': uploaded.size,
          'receipt.url': uploaded.url,
          'receipt.publicId': uploaded.publicId,
          'receipt.resourceType': uploaded.resourceType,
          'receipt.uploadedAt': uploaded.uploadedAt,
        },
        $unset: { 'receipt.data': '' },
      }
    );

    const verified = await Claim.collection.findOne(
      { _id: document._id },
      { projection: { 'receipt.data': 1, 'receipt.publicId': 1 } }
    );
    if (verified?.receipt?.publicId === uploaded.publicId && !verified.receipt.data) {
      migrated += 1;
      process.stdout.write(`Migrated claim ${document._id}.\n`);
      continue;
    }

    if (!update.modifiedCount) {
      await deleteCloudinaryFileOrQueue(uploaded);
      skipped += 1;
      process.stderr.write(`Skipped claim ${document._id}: its receipt changed during migration.\n`);
      continue;
    }
    throw new Error(`Could not verify Cloudinary migration for claim ${document._id}; database file content was retained if the update did not commit.`);
  }

  const employeeCursor = Employee.collection.find(employeeFilter);
  for await (const document of employeeCursor) {
    const photoData = document.photoUrl ? dataUriFile(document.photoUrl) : null;
    if (document.photoUrl?.startsWith('data:')) {
      if (!photoData || !photoData.contentType.startsWith('image/')) {
        employeeFilesSkipped += 1;
        process.stderr.write(`Skipped employee ${document._id} profile photo: content or type is unsupported.\n`);
      } else {
        const uploaded = await uploadCloudinaryFile(photoData, {
          folder: 'hrms/employees/photos',
          publicId: `legacy-photo-${document._id}`,
        });
        const update = await Employee.collection.updateOne(
          { _id: document._id, photoUrl: document.photoUrl },
          { $set: { profilePhoto: uploaded }, $unset: { photoUrl: '' } }
        );
        const verified = await Employee.collection.findOne(
          { _id: document._id },
          { projection: { photoUrl: 1, 'profilePhoto.publicId': 1 } }
        );
        if (verified?.profilePhoto?.publicId === uploaded.publicId && !verified.photoUrl) {
          employeeFilesMigrated += 1;
          process.stdout.write(`Migrated employee ${document._id} profile photo.\n`);
        } else if (!update.modifiedCount) {
          await deleteCloudinaryFileOrQueue(uploaded);
          employeeFilesSkipped += 1;
        } else {
          throw new Error(`Could not verify Cloudinary profile photo migration for employee ${document._id}.`);
        }
      }
    }

    for (const legacyDocument of document.documents || []) {
      if (!String(legacyDocument).startsWith('data:')) continue;
      const file = dataUriFile(legacyDocument);
      if (!file) {
        employeeFilesSkipped += 1;
        process.stderr.write(`Skipped employee ${document._id} document: content or type is unsupported.\n`);
        continue;
      }
      const suffix = createHash('sha256')
        .update(`${document._id}:${legacyDocument}`)
        .digest('hex')
        .slice(0, 20);
      const uploaded = await uploadCloudinaryFile(file, {
        folder: 'hrms/employees/documents',
        publicId: `legacy-document-${document._id}-${suffix}`,
      });
      const update = await Employee.collection.updateOne(
        { _id: document._id, documents: legacyDocument },
        {
          $push: { fileDocuments: uploaded },
          $pull: { documents: legacyDocument },
        }
      );
      const verified = await Employee.collection.findOne(
        { _id: document._id },
        { projection: { documents: 1, 'fileDocuments.publicId': 1 } }
      );
      const stillContainsData = (verified?.documents || []).includes(legacyDocument);
      const hasCloudFile = (verified?.fileDocuments || []).some(({ publicId }) => publicId === uploaded.publicId);
      if (hasCloudFile && !stillContainsData) {
        employeeFilesMigrated += 1;
        process.stdout.write(`Migrated employee ${document._id} document.\n`);
      } else if (!update.modifiedCount) {
        await deleteCloudinaryFileOrQueue(uploaded);
        employeeFilesSkipped += 1;
      } else {
        throw new Error(`Could not verify Cloudinary document migration for employee ${document._id}.`);
      }
    }
  }
};

try {
  await run();
  if (apply) {
    process.stdout.write(`Migration complete: ${migrated} claim receipt(s), ${employeeFilesMigrated} employee file(s) migrated; ${skipped + employeeFilesSkipped} skipped.\n`);
  }
} catch (error) {
  process.stderr.write(`Cloudinary file migration failed: ${error.message}\n`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
