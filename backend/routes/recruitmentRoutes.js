import express from 'express';
import { getJobs, createJob, getCandidates, createCandidate } from '../controllers/recruitmentController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';

const router = express.Router();

router.get('/jobs', protect, rejectEmployee, getJobs);
router.post('/jobs', protect, rejectEmployee, createJob);
router.get('/candidates', protect, rejectEmployee, getCandidates);
router.post('/candidates', protect, rejectEmployee, createCandidate);

export default router;
