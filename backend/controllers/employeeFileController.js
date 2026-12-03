import mongoose from 'mongoose';
import Employee from '../models/Employee.js';
import {
  deleteCloudinaryFileOrQueue,
  downloadCloudinaryFile,
  uploadCloudinaryFile,
} from '../services/cloudinaryFileStorage.js';

const ALLOWED_SIGNATURES = {
  'application/pdf': (buffer) => buffer.subarray(0, 5).toString() === '%PDF-',
  'image/png': (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/jpeg': (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
};

const tenantOf = (req) => req.user?.tenantId || 'default';
const validFile = (file) => Boolean(
  file?.buffer?.length
  && ALLOWED_SIGNATURES[file.mimetype]?.(file.buffer)
);

const loadEmployee = (req) => Employee.findOne({ _id: req.params.id, tenantId: tenantOf(req) });

const sendStoredFile = async (res, file, inline) => {
  const bytes = await downloadCloudinaryFile(file, { attachment: !inline });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${file.fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.send(bytes);
};

const storeEmployeePhoto = async (req, res) => {
  if (!validFile(req.file) || !['image/jpeg', 'image/png'].includes(req.file.mimetype)) {
    return res.status(400).json({ success: false, message: 'The profile photo must be a valid JPG or PNG image.' });
  }
  const employee = await loadEmployee(req);
  if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });

  const uploaded = await uploadCloudinaryFile(req.file, { folder: 'hrms/employees/photos' });
  const previous = employee.profilePhoto
    ? { publicId: employee.profilePhoto.publicId, resourceType: employee.profilePhoto.resourceType }
    : null;
  const filter = { _id: employee._id, tenantId: tenantOf(req) };
  if (previous) filter['profilePhoto.publicId'] = previous.publicId;
  else filter.$or = [{ profilePhoto: null }, { profilePhoto: { $exists: false } }];
  const updatedEmployee = await Employee.findOneAndUpdate(
    filter,
    { $set: { profilePhoto: uploaded } },
    { returnDocument: 'after', runValidators: true }
  );
  if (!updatedEmployee) {
    await deleteCloudinaryFileOrQueue(uploaded);
    return res.status(409).json({ success: false, message: 'The profile photo changed during upload. Refresh and try again.' });
  }
  const cleanup = previous ? await deleteCloudinaryFileOrQueue(previous) : { queued: false };
  res.json({
    success: true,
    data: updatedEmployee,
    ...(cleanup.queued ? { message: 'Profile photo updated. Previous photo deletion is queued for retry.' } : {}),
  });
};

export const uploadEmployeeProfilePhoto = async (req, res) => storeEmployeePhoto(req, res);

export const deleteEmployeeProfilePhoto = async (req, res) => {
  const employee = await loadEmployee(req);
  if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });
  if (!employee.profilePhoto?.publicId) {
    return res.status(404).json({ success: false, message: 'Employee profile photo not found.' });
  }
  const storedFile = {
    publicId: employee.profilePhoto.publicId,
    resourceType: employee.profilePhoto.resourceType,
  };
  const updatedEmployee = await Employee.findOneAndUpdate(
    {
      _id: employee._id,
      tenantId: tenantOf(req),
      'profilePhoto.publicId': storedFile.publicId,
    },
    { $set: { profilePhoto: null } },
    { returnDocument: 'after' }
  );
  if (!updatedEmployee) {
    return res.status(409).json({ success: false, message: 'The profile photo changed before deletion. Refresh and try again.' });
  }
  const cleanup = await deleteCloudinaryFileOrQueue(storedFile);
  res.json({
    success: true,
    data: updatedEmployee,
    message: cleanup.queued
      ? 'Profile photo reference removed. Cloudinary deletion is queued for retry.'
      : 'Profile photo deleted.',
  });
};

export const uploadEmployeeDocumentFile = async (req, res) => {
  if (!validFile(req.file)) {
    return res.status(400).json({ success: false, message: 'The employee document does not match a valid PDF, JPG, or PNG file.' });
  }
  const employee = await loadEmployee(req);
  if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });

  const uploaded = await uploadCloudinaryFile(req.file, { folder: 'hrms/employees/documents' });
  const updatedEmployee = await Employee.findOneAndUpdate(
    { _id: employee._id, tenantId: tenantOf(req) },
    { $push: { fileDocuments: uploaded } },
    { returnDocument: 'after', runValidators: true }
  );
  if (!updatedEmployee) {
    await deleteCloudinaryFileOrQueue(uploaded);
    return res.status(404).json({ success: false, message: 'Employee not found.' });
  }
  res.status(201).json({ success: true, data: updatedEmployee });
};

export const deleteEmployeeDocumentFile = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.fileId)) {
    return res.status(400).json({ success: false, message: 'A valid employee document ID is required.' });
  }
  const employee = await loadEmployee(req);
  if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });
  const file = employee.fileDocuments.id(req.params.fileId);
  if (!file) return res.status(404).json({ success: false, message: 'Employee document not found.' });
  const storedFile = { publicId: file.publicId, resourceType: file.resourceType };
  const updatedEmployee = await Employee.findOneAndUpdate(
    {
      _id: employee._id,
      tenantId: tenantOf(req),
      fileDocuments: { $elemMatch: { _id: req.params.fileId, publicId: storedFile.publicId } },
    },
    { $pull: { fileDocuments: { _id: req.params.fileId, publicId: storedFile.publicId } } },
    { returnDocument: 'after' }
  );
  if (!updatedEmployee) {
    return res.status(409).json({ success: false, message: 'The employee document changed before deletion. Refresh and try again.' });
  }
  const cleanup = await deleteCloudinaryFileOrQueue(storedFile);
  res.json({
    success: true,
    data: updatedEmployee,
    message: cleanup.queued
      ? 'Employee document reference removed. Cloudinary deletion is queued for retry.'
      : 'Employee document deleted.',
  });
};

const findEmployeeFile = (employee, fileId) => (
  String(employee.profilePhoto?._id || '') === fileId
    ? employee.profilePhoto
    : employee.fileDocuments.id(fileId)
);

export const downloadEmployeeFile = async (req, res) => {
  const employee = await loadEmployee(req);
  if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });
  const file = findEmployeeFile(employee, req.params.fileId);
  if (!file?.publicId) return res.status(404).json({ success: false, message: 'Employee file not found.' });
  return sendStoredFile(res, file, req.query.inline === 'true');
};

export const downloadOwnEmployeeFile = async (req, res) => {
  const file = findEmployeeFile(req.employee, req.params.fileId);
  if (!file?.publicId) return res.status(404).json({ success: false, message: 'Employee file not found.' });
  return sendStoredFile(res, file, req.query.inline === 'true');
};
