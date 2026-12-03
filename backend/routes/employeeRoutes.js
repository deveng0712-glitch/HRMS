import express from 'express';
import {
  getEmployees,
  createEmployee,
  getEmployeeById,
  updateEmployee,
  deleteEmployee,
  createEmployeeAccount,
} from '../controllers/employeeController.js';
import protect from '../middleware/auth.js';
import authorize from '../middleware/authorize.js';
import rejectEmployee from '../middleware/rejectEmployee.js';
import {
  deleteEmployeeDocumentFile,
  deleteEmployeeProfilePhoto,
  downloadEmployeeFile,
  uploadEmployeeDocumentFile,
  uploadEmployeeProfilePhoto,
} from '../controllers/employeeFileController.js';
import {
  handleEmployeeFileUploadError,
  uploadEmployeeDocument,
  uploadEmployeePhoto,
} from '../middleware/employeeFileUpload.js';

const router = express.Router();
const parsePhoto = (req, res, next) => uploadEmployeePhoto.single('photo')(req, res, (error) => {
  if (error) return handleEmployeeFileUploadError(error, req, res, next);
  return next();
});
const parseDocument = (req, res, next) => uploadEmployeeDocument.single('document')(req, res, (error) => {
  if (error) return handleEmployeeFileUploadError(error, req, res, next);
  return next();
});

router.route('/').get(protect, rejectEmployee, getEmployees).post(protect, rejectEmployee, createEmployee);
router.post('/:id/account', protect, authorize('Super Admin', 'HR Admin', 'HR Executive'), createEmployeeAccount);
router.get('/:id/files/:fileId', protect, rejectEmployee, downloadEmployeeFile);
router.post('/:id/photo', protect, rejectEmployee, parsePhoto, uploadEmployeeProfilePhoto);
router.delete('/:id/photo', protect, rejectEmployee, deleteEmployeeProfilePhoto);
router.post('/:id/documents', protect, rejectEmployee, parseDocument, uploadEmployeeDocumentFile);
router.delete('/:id/documents/:fileId', protect, rejectEmployee, deleteEmployeeDocumentFile);
router.route('/:id').get(protect, rejectEmployee, getEmployeeById).put(protect, rejectEmployee, updateEmployee).delete(protect, rejectEmployee, deleteEmployee);

export default router;
