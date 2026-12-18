import mongoose from 'mongoose';
import Company from '../models/Company.js';
import SystemSetting from '../models/SystemSetting.js';
import Employee from '../models/Employee.js';
import { notifyEmployees, notifyTenantAdmins } from '../services/notificationService.js';

const getStoredKey = (tenantId, key) => `${encodeURIComponent(tenantId)}:${key}`;
const serializeSetting = (setting, tenantId) => {
  const serialized = setting.toObject ? setting.toObject() : setting;
  const prefix = `${encodeURIComponent(tenantId)}:`;
  return {
    ...serialized,
    key: serialized.key.startsWith(prefix)
      ? serialized.key.slice(prefix.length)
      : serialized.key,
  };
};

export const getSettings = async (req, res) => {
  const tenantId = req.user.tenantId || 'default';
  const settings = await SystemSetting.find({ tenantId }).sort({ createdAt: -1 });
  res.json({ success: true, data: settings.map((setting) => serializeSetting(setting, tenantId)) });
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
        const storedKey = getStoredKey(tenantId, key);
        const existing = await SystemSetting.findOne({
          tenantId,
          key: { $in: [key, storedKey] },
        }).session(session);
        const item = existing
          ? await SystemSetting.findOneAndUpdate(
            { _id: existing._id, tenantId },
            { $set: { value, tenantId } },
            { returnDocument: 'after', runValidators: true, session }
          )
          : await SystemSetting.findOneAndUpdate(
            { key: storedKey, tenantId },
            { $set: { key: storedKey, value, tenantId } },
            { returnDocument: 'after', upsert: true, runValidators: true, session }
          );
        results.push(serializeSetting(item, tenantId));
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
      tenantId,
    });
  }

  res.json({ success: true, data: company });
};
