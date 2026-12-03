import Job from '../models/Job.js';
import Candidate from '../models/Candidate.js';
import Department from '../models/Department.js';
import { notifyTenantAdmins } from '../services/notificationService.js';

export const getJobs = async (req, res) => {
  const jobs = await Job.find({ tenantId: req.user.tenantId || 'default' }).sort({ createdAt: -1 });
  res.json({ success: true, data: jobs });
};

export const createJob = async (req, res) => {
  const tenantId = req.user.tenantId || 'default';
  if (req.body.department && !(await Department.exists({
    _id: req.body.department,
    tenantId,
    isActive: { $ne: false },
  }))) {
    return res.status(400).json({ success: false, message: 'Selected department is unavailable.' });
  }
  const job = await Job.create({ ...req.body, tenantId });
  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: req.user.tenantId, excludeUserId: req.user._id,
    title: 'Recruitment job created', message: `The ${job.title || 'new'} position was opened.`,
  });
  res.status(201).json({ success: true, data: job });
};

export const getCandidates = async (req, res) => {
  const candidates = await Candidate.find({ tenantId: req.user.tenantId || 'default' })
    .populate({ path: 'position', match: { tenantId: req.user.tenantId || 'default' } })
    .sort({ createdAt: -1 });
  res.json({ success: true, data: candidates });
};

export const createCandidate = async (req, res) => {
  const tenantId = req.user.tenantId || 'default';
  const position = await Job.findOne({ _id: req.body.position, tenantId });
  if (!position) {
    return res.status(400).json({ success: false, message: 'Selected recruitment position is unavailable.' });
  }
  const email = String(req.body.email || '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ success: false, message: 'A valid candidate email address is required.' });
  }
  const candidate = await Candidate.create({ ...req.body, email, tenantId });
  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: req.user.tenantId, excludeUserId: req.user._id,
    title: 'Candidate added', message: `A candidate was added for ${candidate.position || 'a recruitment position'}.`,
  });
  res.status(201).json({ success: true, data: candidate });
};
