import express from 'express';
import { getDashboardSummary } from '../controllers/dashboardController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';

const router = express.Router();

router.get('/summary', protect, rejectEmployee, getDashboardSummary);

export default router;
