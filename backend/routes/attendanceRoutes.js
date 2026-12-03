import express from 'express';
import {
  getAttendances,
  getMyAttendance,
  createAttendance,
  checkIn,
  checkOut,
} from '../controllers/attendanceController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';
import requireAttendancePermission from '../middleware/requireAttendancePermission.js';
import {
  getAttendanceRegularizations,
  updateAttendanceRegularization,
} from '../controllers/attendanceRegularizationController.js';

const router = express.Router();

router.get('/regularizations', protect, rejectEmployee, requireAttendancePermission('view'), getAttendanceRegularizations);
router.put('/regularizations/:id/status', protect, rejectEmployee, requireAttendancePermission('approve'), updateAttendanceRegularization);
router.route('/').get(protect, rejectEmployee, getAttendances).post(protect, rejectEmployee, createAttendance);
router.get('/mine', protect, getMyAttendance);
router.post('/check-in', protect, checkIn);
router.post('/check-out', protect, checkOut);

export default router;
