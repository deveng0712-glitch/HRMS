import Designation from '../models/Designation.js';
import Department from '../models/Department.js';
import Employee from '../models/Employee.js';
import { notifyEmployees, notifyTenantAdmins } from '../services/notificationService.js';

export const getDesignations = async (req, res) => {
  const filter = {
    tenantId: req.user.tenantId || 'default',
    ...(req.query.includeInactive === 'true' ? {} : { isActive: { $ne: false } }),
  };
  const designations = await Designation.find(filter).populate('department').sort({ createdAt: -1 });
  res.json({ success: true, data: designations });
};

export const createDesignation = async (req, res) => {
  const tenantId = req.user.tenantId || 'default';
  const department = await Department.findOne({
    _id: req.body.department,
    tenantId,
    isActive: { $ne: false },
  });
  if (!department) {
    return res.status(400).json({ success: false, message: 'Selected department is inactive or unavailable.' });
  }
  const designation = await Designation.create({ ...req.body, tenantId });
  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: designation.tenantId, excludeUserId: req.user._id,
    title: 'Designation created', message: `${designation.title} was added as a designation.`,
  });
  res.status(201).json({ success: true, data: designation });
};

export const updateDesignation = async (req, res) => {
  const tenantId = req.user.tenantId || 'default';
  const current = await Designation.findOne({ _id: req.params.id, tenantId });
  if (!current) {
    return res.status(404).json({ success: false, message: 'Designation not found' });
  }
  const updates = { ...req.body };
  delete updates.tenantId;
  delete updates._id;
  if (updates.department) {
    const department = await Department.findOne({
      _id: updates.department,
      tenantId,
      isActive: { $ne: false },
    });
    if (!department) {
      return res.status(400).json({ success: false, message: 'Selected department is inactive or unavailable.' });
    }
  }
  const designation = await Designation.findOneAndUpdate(
    { _id: req.params.id, tenantId },
    { $set: updates },
    { returnDocument: 'after', runValidators: true }
  );
  if (!designation) {
    return res.status(404).json({ success: false, message: 'Designation not found' });
  }

  const employees = await Employee.find({
    designation: designation._id,
    tenantId: designation.tenantId,
    isDeleted: { $ne: true },
  }).select('user');
  await Promise.all([
    notifyEmployees({
      io: req.app.get('io'), employees, tenantId: designation.tenantId,
      title: 'Designation updated', message: `Your ${designation.title} designation details were updated.`,
    }),
    notifyTenantAdmins({
      io: req.app.get('io'), tenantId: designation.tenantId, excludeUserId: req.user._id,
      title: 'Designation updated', message: `${designation.title} designation details were updated.`,
    }),
  ]);
  res.json({ success: true, data: designation });
};

export const deleteDesignation = async (req, res) => {
  const designation = await Designation.findOneAndUpdate(
    { _id: req.params.id, tenantId: req.user.tenantId || 'default' },
    { $set: { isActive: false } },
    { returnDocument: 'after', runValidators: true }
  );
  if (!designation) {
    return res.status(404).json({ success: false, message: 'Designation not found' });
  }

  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: designation.tenantId, excludeUserId: req.user._id,
    title: 'Designation deactivated', message: `${designation.title} was deactivated.`,
    type: 'warning',
  });
  res.json({ success: true, message: 'Designation deactivated' });
};
