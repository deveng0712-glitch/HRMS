import express from 'express';
import {
  getDesignations,
  createDesignation,
  updateDesignation,
  deleteDesignation,
} from '../controllers/designationController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';

const router = express.Router();

router.route('/').get(protect, rejectEmployee, getDesignations).post(protect, rejectEmployee, createDesignation);
router.route('/:id').put(protect, rejectEmployee, updateDesignation).delete(protect, rejectEmployee, deleteDesignation);

export default router;
