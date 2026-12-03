import express from 'express';
import { applyForLeave, cancelLeaveApplication, getEmployeePortal } from '../controllers/employeePortalController.js';
import { createAttendanceRegularization } from '../controllers/attendanceRegularizationController.js';
import { downloadPayslip } from '../controllers/payrollController.js';
import { downloadOwnEmployeeFile } from '../controllers/employeeFileController.js';
import protect from '../middleware/auth.js';
import requireEmployeeProfile from '../middleware/requireEmployeeProfile.js';

const router = express.Router();

router.use(protect, requireEmployeeProfile);
router.get('/', getEmployeePortal);
router.post('/attendance/regularizations', createAttendanceRegularization);
router.post('/leaves', applyForLeave);
router.patch('/leaves/:id/cancel', cancelLeaveApplication);
router.get('/payroll/:id/payslip', downloadPayslip);
router.get('/files/:fileId', downloadOwnEmployeeFile);

export default router;
