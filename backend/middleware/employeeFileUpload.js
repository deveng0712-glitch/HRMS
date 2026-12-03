import multer from 'multer';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png']);
const DOCUMENT_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

const createUpload = (allowedTypes) => multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!allowedTypes.has(file.mimetype)) {
      callback(new Error('Upload a PDF, JPG, or PNG file no larger than 5 MB.'));
      return;
    }
    callback(null, true);
  },
});

export const uploadEmployeePhoto = createUpload(IMAGE_TYPES);
export const uploadEmployeeDocument = createUpload(DOCUMENT_TYPES);

export const handleEmployeeFileUploadError = (error, req, res, next) => {
  if (!error) return next();
  const message = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE'
    ? 'Employee files must be 5 MB or smaller.'
    : error.message || 'Unable to upload the employee file.';
  return res.status(400).json({ success: false, message });
};
