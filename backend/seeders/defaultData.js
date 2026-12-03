import mongoose from 'mongoose';
import Company from '../models/Company.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import LeaveType from '../models/LeaveType.js';
import SystemLogConfig from '../models/SystemLogConfig.js';
import User from '../models/User.js';
import { isPasswordStrong } from '../utils/password.js';

const defaultDepartments = [
  { name: 'Human Resources', code: 'HR', description: 'Core people operations team' },
  { name: 'Engineering', code: 'ENG', description: 'Software and product engineering team' },
  { name: 'Finance', code: 'FIN', description: 'Accounts, payroll, and budgeting' },
  { name: 'Sales', code: 'SAL', description: 'Revenue generation and client accounts' },
  { name: 'Operations', code: 'OPS', description: 'Business operations and delivery' },
  { name: 'Software', code: 'SFT', description: 'Software development and maintenance' },
];

const defaultDesignations = {
  'Human Resources': [
    { title: 'HR Manager', level: 1, description: 'Responsible for HR operations and people strategy' },
    { title: 'HR Executive', level: 2, description: 'Supports recruitment, onboarding, and employee lifecycle' },
    { title: 'Recruiter', level: 2, description: 'Handles sourcing and candidate coordination' },
  ],
  Engineering: [
    { title: 'Engineering Manager', level: 1, description: 'Leads technical delivery and team planning' },
    { title: 'Senior Developer', level: 2, description: 'Owns feature development and mentoring' },
    { title: 'Frontend Developer', level: 3, description: 'Builds user-facing interfaces and experiences' },
  ],
  Finance: [
    { title: 'Finance Manager', level: 1, description: 'Manages financial planning and controls' },
    { title: 'Accountant', level: 2, description: 'Tracks ledger and payroll reports' },
  ],
  Sales: [
    { title: 'Sales Manager', level: 1, description: 'Leads pipeline and customer growth' },
    { title: 'Business Development Executive', level: 2, description: 'Builds prospects and drives conversions' },
  ],
  Operations: [
    { title: 'Operations Manager', level: 1, description: 'Owns process execution and team coordination' },
    { title: 'Operations Analyst', level: 2, description: 'Improves workflows and reporting' },
  ],
};

const defaultLeaveTypes = [
  { name: 'Sick Leave', code: 'SL', isPaid: true },
  { name: 'Casual Leave', code: 'CL', isPaid: true },
  { name: 'Privilege Leave', code: 'PL', isPaid: true },
  { name: 'Earned Leave', code: 'EL', isPaid: true },
  { name: 'Leave Without Pay', code: 'LWP', isPaid: false },
];

export const validateBootstrapAdminConfiguration = () => {
  const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;

  if (!email && !password) {
    const tenantId = String(process.env.BOOTSTRAP_ADMIN_TENANT_ID || 'default').trim();
    if (!tenantId) throw new Error('BOOTSTRAP_ADMIN_TENANT_ID cannot be empty.');
    return { email, password, tenantId };
  }

  if (
    !email
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || !password
    || !isPasswordStrong(password)
    || password.length < 16
  ) {
    throw new Error(
      'Set a valid BOOTSTRAP_ADMIN_EMAIL and a strong BOOTSTRAP_ADMIN_PASSWORD of at least 16 characters.'
    );
  }

  const tenantId = String(process.env.BOOTSTRAP_ADMIN_TENANT_ID || 'default').trim();
  if (!tenantId) throw new Error('BOOTSTRAP_ADMIN_TENANT_ID cannot be empty.');

  return { email, password, tenantId };
};

const getBootstrapAdmin = async ({ email, password, tenantId }) => {
  const legacyAdmin = await User.findOne({ email: 'admin@hrmsportal.com' });
  if (
    process.env.NODE_ENV === 'production'
    && legacyAdmin
    && await legacyAdmin.matchPassword('Admin@123')
  ) {
    throw new Error('The legacy default Super Admin password is active. Change it manually before initializing production.');
  }

  const activeSuperAdmin = await User.findOne({
    tenantId,
    role: 'Super Admin',
    isActive: true,
  });
  if (email) {
    const configuredAdmin = await User.findOne({ email });
    if (configuredAdmin && configuredAdmin.role !== 'Super Admin') {
      throw new Error('BOOTSTRAP_ADMIN_EMAIL belongs to an account that is not a Super Admin. No account was changed.');
    }
    if (configuredAdmin) {
      if (configuredAdmin.tenantId !== tenantId) {
        throw new Error('BOOTSTRAP_ADMIN_EMAIL belongs to a Super Admin in a different tenant. No account was changed.');
      }
      if (!configuredAdmin.isActive && !activeSuperAdmin) {
        throw new Error('The configured Super Admin is inactive. Reactivate it manually; no account was changed.');
      }
      return { user: configuredAdmin, created: false };
    }
  }

  if (activeSuperAdmin) return { user: activeSuperAdmin, created: false };
  if (!email || !password) {
    throw new Error(
      'No active Super Admin exists. Configure BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD before initializing.'
    );
  }

  const created = await User.create({
    name: String(process.env.BOOTSTRAP_ADMIN_NAME || '').trim() || 'HRMS Administrator',
    email,
    password,
    role: 'Super Admin',
    permissionsConfigured: true,
    permissions: [],
    tenantId,
  });
  return { user: created, created: true };
};

export const seedDefaultData = async () => {
  if (mongoose.connection.readyState !== 1) {
    throw new Error('Connect to MongoDB before initializing the database.');
  }

  const bootstrap = validateBootstrapAdminConfiguration();
  const { tenantId } = bootstrap;
  const retentionDays = Number(process.env.LOG_RETENTION_DAYS || 30);
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    throw new Error('LOG_RETENTION_DAYS must be an integer between 1 and 3650.');
  }

  const admin = await getBootstrapAdmin(bootstrap);
  await SystemLogConfig.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global', retentionDays } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true }
  );

  for (const departmentData of defaultDepartments) {
    const department = await Department.findOneAndUpdate(
      { code: departmentData.code },
      { $setOnInsert: { ...departmentData, tenantId } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );

    if (department.tenantId !== tenantId) {
      throw new Error(`Department code ${departmentData.code} already belongs to a different tenant.`);
    }

    for (const designationData of defaultDesignations[departmentData.name] || []) {
      await Designation.findOneAndUpdate(
        { title: designationData.title, department: department._id, tenantId },
        { $setOnInsert: { ...designationData, department: department._id, tenantId } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
      );
    }
  }

  await Company.findOneAndUpdate(
    { tenantId },
    { $setOnInsert: { name: 'HRMS Portal', tenantId } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  );

  for (const leaveType of defaultLeaveTypes) {
    await LeaveType.findOneAndUpdate(
      { tenantId, code: leaveType.code },
      { $setOnInsert: { ...leaveType, duration: 0, tenantId } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
  }

  return { adminCreated: admin.created };
};
