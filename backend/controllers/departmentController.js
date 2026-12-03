import Department from '../models/Department.js';
import Employee from '../models/Employee.js';
import { notifyEmployees, notifyTenantAdmins } from '../services/notificationService.js';

export const getDepartments = async (req, res) => {
  const filter = {
    tenantId: req.user.tenantId || 'default',
    ...(req.query.includeInactive === 'true' ? {} : { isActive: { $ne: false } }),
  };
  const departments = await Department.find(filter).sort({ createdAt: -1 });
  res.json({ success: true, data: departments });
};

export const createDepartment = async (req, res) => {
  const tenantId = req.user.tenantId || 'default';
  if (req.body.head && !(await Employee.exists({ _id: req.body.head, tenantId }))) {
    return res.status(400).json({ success: false, message: 'Selected department head is unavailable.' });
  }
  const department = await Department.create({ ...req.body, tenantId });
  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: department.tenantId, excludeUserId: req.user._id,
    title: 'Department created', message: `${department.name} was added as a department.`,
  });
  res.status(201).json({ success: true, data: department });
};

export const updateDepartment = async (req, res) => {
  const tenantId = req.user.tenantId || 'default';
  const updates = { ...req.body };
  delete updates.tenantId;
  delete updates._id;
  if (updates.head && !(await Employee.exists({ _id: updates.head, tenantId }))) {
    return res.status(400).json({ success: false, message: 'Selected department head is unavailable.' });
  }
  const department = await Department.findOneAndUpdate(
    { _id: req.params.id, tenantId },
    { $set: updates },
    { returnDocument: 'after', runValidators: true }
  );
  if (!department) {
    return res.status(404).json({ success: false, message: 'Department not found' });
  }

  const employees = await Employee.find({
    department: department._id,
    tenantId: department.tenantId,
    isDeleted: { $ne: true },
  }).select('user');
  await Promise.all([
    notifyEmployees({
      io: req.app.get('io'), employees, tenantId: department.tenantId,
      title: 'Department updated', message: `The ${department.name} department details were updated.`,
    }),
    notifyTenantAdmins({
      io: req.app.get('io'), tenantId: department.tenantId, excludeUserId: req.user._id,
      title: 'Department updated', message: `${department.name} department details were updated.`,
    }),
  ]);
  res.json({ success: true, data: department });
};

export const deleteDepartment = async (req, res) => {
  const department = await Department.findOneAndDelete({
    _id: req.params.id,
    tenantId: req.user.tenantId || 'default',
  });
  if (!department) {
    return res.status(404).json({ success: false, message: 'Department not found' });
  }

  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: department.tenantId, excludeUserId: req.user._id,
    title: 'Department deleted', message: `${department.name} was deleted.`,
    type: 'warning',
  });
  res.json({ success: true, message: 'Department deleted' });
};
