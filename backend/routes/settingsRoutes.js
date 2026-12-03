import express from 'express';
import { getSettings, updateSettings, getCompanyProfile } from '../controllers/settingsController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';

const router = express.Router();

router.get('/', protect, rejectEmployee, getSettings);
router.put('/', protect, rejectEmployee, updateSettings);
router.get('/company', protect, rejectEmployee, getCompanyProfile);

export default router;
