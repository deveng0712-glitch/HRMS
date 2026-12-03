import mongoose from 'mongoose';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import Company from '../models/Company.js';
import LeaveType from '../models/LeaveType.js';
import RefreshTokenSession from '../models/RefreshTokenSession.js';
import PasswordResetToken from '../models/PasswordResetToken.js';
import { isPasswordStrong } from '../utils/password.js';
import { recordSystemLog } from '../services/systemLogger.js';

const provisionSuperAdmin = async () => {
  const bootstrapEmail = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const bootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const hasBootstrapConfig = Boolean(bootstrapEmail || bootstrapPassword);

  if (
    hasBootstrapConfig
    && (
      !bootstrapEmail
      || !bootstrapPassword
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bootstrapEmail)
      || !isPasswordStrong(bootstrapPassword)
      || (process.env.NODE_ENV === 'production' && bootstrapPassword.length < 16)
    )
  ) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL and a strong BOOTSTRAP_ADMIN_PASSWORD are required together.');
  }

  const legacyAdmin = await User.findOne({ email: 'admin@hrmsportal.com' });
  const legacyPasswordActive = legacyAdmin && await legacyAdmin.matchPassword('Admin@123');
  if (process.env.NODE_ENV === 'production' && legacyPasswordActive) {
    if (!hasBootstrapConfig || bootstrapEmail !== legacyAdmin.email) {
      throw new Error(
        'The legacy default Super Admin password is still active. Set BOOTSTRAP_ADMIN_EMAIL to admin@hrmsportal.com and provide a new BOOTSTRAP_ADMIN_PASSWORD to rotate it before deployment.'
      );
    }

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const user = await User.findById(legacyAdmin._id).session(session);
        user.password = bootstrapPassword;
        user.authVersion = (user.authVersion || 0) + 1;
        user.refreshToken = '';
        await user.save({ session });
        await RefreshTokenSession.updateMany(
          { user: user._id, revokedAt: null },
          { $set: { revokedAt: new Date() } },
          { session }
        );
        await PasswordResetToken.updateMany(
          { user: user._id, usedAt: null, revokedAt: null },
          { $set: { revokedAt: new Date(), otpHash: null, otpExpiresAt: null } },
          { session }
        );
      });
    } finally {
      await session.endSession();
    }
  }

  if (hasBootstrapConfig) {
    const existing = await User.findOne({ email: bootstrapEmail });
    if (!existing) {
      await User.create({
        name: process.env.BOOTSTRAP_ADMIN_NAME || 'HRMS Administrator',
        email: bootstrapEmail,
        password: bootstrapPassword,
        role: 'Super Admin',
        permissionsConfigured: true,
        permissions: [],
        tenantId: process.env.BOOTSTRAP_ADMIN_TENANT_ID || 'default',
      });
    } else if (existing.role !== 'Super Admin') {
      throw new Error('BOOTSTRAP_ADMIN_EMAIL belongs to an account that is not a Super Admin.');
    }
  }

  if (
    process.env.NODE_ENV === 'production'
    && !(await User.exists({ role: 'Super Admin', isActive: true }))
  ) {
    throw new Error('A Super Admin account is required. Configure BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD.');
  }
};

const seedDefaultData = async () => {
  try {
    await provisionSuperAdmin();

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

    for (const departmentData of defaultDepartments) {
      const department = await Department.findOneAndUpdate(
        { name: departmentData.name },
        { $set: departmentData },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
      );

      const lookups = defaultDesignations[departmentData.name] || [];
      for (const designationData of lookups) {
        await Designation.findOneAndUpdate(
          { title: designationData.title, department: department._id },
          { $set: { ...designationData, department: department._id } },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        );
      }
    }

    if (!(await Company.findOne({ name: 'HRMS Portal' }))) {
      await Company.create({
        name: 'HRMS Portal',
        legalName: 'HRMS Portal Pvt. Ltd.',
        phone: '+91-0000000000',
        email: 'hr@company.com',
        website: 'https://example.com',
      });
    }

    const defaultLeaveTypes = [
      { name: 'Sick Leave', code: 'SL', isPaid: true },
      { name: 'Casual Leave', code: 'CL', isPaid: true },
      { name: 'Privilege Leave', code: 'PL', isPaid: true },
      { name: 'Earned Leave', code: 'EL', isPaid: true },
      { name: 'Leave Without Pay', code: 'LWP', isPaid: false },
    ];
    for (const leaveType of defaultLeaveTypes) {
      await LeaveType.updateOne(
        { tenantId: 'default', code: leaveType.code },
        { $setOnInsert: { ...leaveType, duration: 0, tenantId: 'default' } },
        { upsert: true }
      );
    }
  } catch (error) {
    throw error;
  }
};

const ensureEmployeeIndexes = async () => {
  const collections = mongoose.connection.db.listCollections(
    { name: Employee.collection.name },
    { nameOnly: true }
  );

  if (await collections.hasNext()) {
    const indexes = await Employee.collection.indexes();
    const userIndex = indexes.find(
      ({ key }) => key.user === 1 && Object.keys(key).length === 1
    );

    if (
      userIndex
      && (
        !userIndex.unique
        || userIndex.partialFilterExpression?.user?.$type !== 'objectId'
      )
    ) {
      await Employee.collection.dropIndex(userIndex.name);
    }
  }

  await Employee.createIndexes();
};

const connectDB = async () => {
  try {
    const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hrms_portal?replicaSet=rs0';
    const conn = await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 5000,
    });
    const topology = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!topology.setName && topology.msg !== 'isdbgrid') {
      const error = new Error(
        'MongoDB is running as a standalone server. Configure and initiate a replica set (for example, rs0) before starting HRMS.'
      );
      error.code = 'MONGO_REPLICA_SET_REQUIRED';
      throw error;
    }
    recordSystemLog({
      module: 'Database',
      operation: 'connection',
      message: 'Persistent MongoDB connection established',
    });
    await ensureEmployeeIndexes();
    await seedDefaultData();
  } catch (error) {
    if (error.code === 'MONGO_REPLICA_SET_REQUIRED') {
      await mongoose.disconnect();
      await recordSystemLog({
        level: 'error',
        severity: 'CRITICAL',
        module: 'Database',
        operation: 'replica set validation',
        message: 'MongoDB does not support required transactions',
        errorMessage: error.message,
        errorCode: error.code,
      });
      throw error;
    }
    await mongoose.disconnect();
    await recordSystemLog({
      level: 'error',
      severity: 'CRITICAL',
      module: 'Database',
      operation: 'database connection',
      message: 'Persistent MongoDB connection failed',
      errorMessage: error.message,
      errorCode: error.code,
    });
    throw new Error(`Could not connect to the configured MongoDB database: ${error.message}`);
  }
};

export default connectDB;

