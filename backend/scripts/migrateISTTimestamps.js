import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Attendance from '../models/Attendance.js';
import AttendanceRegularization from '../models/AttendanceRegularization.js';
import AuditLog from '../models/AuditLog.js';
import Branch from '../models/Branch.js';
import Candidate from '../models/Candidate.js';
import Claim from '../models/Claim.js';
import ClaimPeriodLock from '../models/ClaimPeriodLock.js';
import ClaimPolicy from '../models/ClaimPolicy.js';
import Company from '../models/Company.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import Employee from '../models/Employee.js';
import Job from '../models/Job.js';
import LeaveApplication from '../models/LeaveApplication.js';
import LeaveAllocation from '../models/LeaveAllocation.js';
import LeaveAllocationBatch from '../models/LeaveAllocationBatch.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveType from '../models/LeaveType.js';
import Notification from '../models/Notification.js';
import Payroll from '../models/Payroll.js';
import PasswordResetToken from '../models/PasswordResetToken.js';
import RefreshTokenSession from '../models/RefreshTokenSession.js';
import SystemSetting from '../models/SystemSetting.js';
import User from '../models/User.js';
import { parsePersistedTimestamp } from '../utils/timezone.js';

dotenv.config();

const models = [
  Attendance,
  AttendanceRegularization,
  AuditLog,
  Branch,
  Candidate,
  Claim,
  ClaimPeriodLock,
  ClaimPolicy,
  Company,
  Department,
  Designation,
  Employee,
  Job,
  LeaveApplication,
  LeaveAllocation,
  LeaveAllocationBatch,
  LeaveBalance,
  LeaveType,
  Notification,
  Payroll,
  PasswordResetToken,
  RefreshTokenSession,
  SystemSetting,
  User,
];

const migrateModel = async (model) => {
  const collection = model.collection;
  const cursor = collection.find(
    { $or: [{ createdAt: { $type: 'string' } }, { updatedAt: { $type: 'string' } }] },
    { projection: { createdAt: 1, updatedAt: 1 } }
  );
  let operations = [];
  let migrated = 0;
  let skipped = 0;

  const writeBatch = async () => {
    if (!operations.length) return;
    await collection.bulkWrite(operations, { ordered: false });
    operations = [];
  };

  for await (const document of cursor) {
    const set = {};
    for (const field of ['createdAt', 'updatedAt']) {
      if (typeof document[field] !== 'string') continue;
      const timestamp = parsePersistedTimestamp(document[field]);
      if (timestamp) set[field] = timestamp;
      else skipped += 1;
    }
    if (!Object.keys(set).length) continue;

    operations.push({
      updateOne: {
        filter: { _id: document._id },
        update: { $set: set },
      },
    });
    migrated += 1;
    if (operations.length >= 500) await writeBatch();
  }

  await writeBatch();
  console.log(`${model.modelName}: converted ${migrated} document(s), skipped ${skipped} invalid timestamp(s)`);
};

const migrate = async () => {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/hrms_portal');
  try {
    for (const model of models) {
      await migrateModel(model);
    }
  } finally {
    await mongoose.disconnect();
  }
};

migrate().catch((error) => {
  console.error('IST timestamp migration failed:', error);
  process.exitCode = 1;
});
