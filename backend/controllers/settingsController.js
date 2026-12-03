import mongoose from 'mongoose';
import Company from '../models/Company.js';
import SystemSetting from '../models/SystemSetting.js';
import Employee from '../models/Employee.js';
import { notifyEmployees, notifyTenantAdmins } from '../services/notificationService.js';

export const getSettings = async (req, res) => {
  const settings = await SystemSetting.find({ tenantId: req.user.tenantId || 'default' }).sort({ createdAt: -1 });
  res.json({ success: true, data: settings });
};

export const updateSettings = async (req, res) => {
  const updates = req.body;
  if (
    !updates
    || typeof updates !== 'object'
    || Array.isArray(updates)
    || Object.keys(updates).length > 50
    || Object.keys(updates).some((key) => !/^[a-zA-Z0-9._-]{1,100}$/.test(key))
  ) {
    return res.status(400).json({ success: false, message: 'A valid settings object is required.' });
  }

  const tenantId = req.user.tenantId || 'default';
  const session = await mongoose.startSession();
  let results = [];
  try {
    await session.withTransaction(async () => {
      results = [];
      for (const [key, value] of Object.entries(updates)) {
        const item = await SystemSetting.findOneAndUpdate(
          { key, tenantId },
          { $set: { key, value, tenantId } },
          { returnDocument: 'after', upsert: true, runValidators: true, session }
        );
        results.push(item);
      }
    });
  } finally {
    await session.endSession();
  }

  const employees = await Employee.find({
    tenantId,
    isDeleted: { $ne: true },
    employmentStatus: { $nin: ['Inactive', 'Terminated'] },
  }).select('user');
  await Promise.all([
    notifyEmployees({
      io: req.app.get('io'), employees, tenantId,
      title: 'Company settings updated',
      message: 'Company settings were updated by your administrator.',
    }),
    notifyTenantAdmins({
      io: req.app.get('io'), tenantId, excludeUserId: req.user._id,
      title: 'Company settings updated', message: 'Company settings were updated.',
    }),
  ]);
  res.json({ success: true, data: results });
};

export const getCompanyProfile = async (req, res) => {
  const tenantId = req.user.tenantId || 'default';
  let company = await Company.findOne({ tenantId });
  if (!company) {
    company = await Company.create({
      name: 'HRMS Portal',
      legalName: 'HRMS Portal Pvt. Ltd.',
      phone: '+91-0000000000',
      email: 'hr@company.com',
      website: 'https://example.com',
      tenantId,
    });
  }

  res.json({ success: true, data: company });
};
