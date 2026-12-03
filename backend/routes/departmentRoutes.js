import express from 'express';
import {
  getDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
} from '../controllers/departmentController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';

const router = express.Router();

router.route('/').get(protect, rejectEmployee, getDepartments).post(protect, rejectEmployee, createDepartment);
router.route('/:id').put(protect, rejectEmployee, updateDepartment).delete(protect, rejectEmployee, deleteDepartment);

export default router;
