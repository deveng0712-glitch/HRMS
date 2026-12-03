import express from 'express';
import {
  exportSystemLogs,
  getSystemLogRetention,
  listSystemLogs,
  updateSystemLogRetention,
} from '../controllers/systemLogController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';

const router = express.Router();
router.use(protect, rejectEmployee);
router.get('/export', exportSystemLogs);
router.get('/retention', getSystemLogRetention);
router.put('/retention', updateSystemLogRetention);
router.get('/', listSystemLogs);

export default router;
