import mongoose from 'mongoose';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveApplication from '../models/LeaveApplication.js';
import Employee from '../models/Employee.js';
import { getISTDayRange } from '../utils/dateTime.js';

export const currentLeaveYear = () => Number(new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
}).format(new Date()));

export const withLeaveTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    if (/Transaction numbers are only allowed|replica set|mongos/i.test(error.message || '')) {
      error.statusCode = 503;
      error.message = 'Leave balance changes require MongoDB transactions. Configure MongoDB as a replica set.';
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

export const publishLeaveChange = (io, tenantId) => {
  if (io) io.to(`leaves:${tenantId || 'default'}`).emit('leaves:changed');
};

export const getOrCreateBalance = async ({
  employee, leaveType, year, tenantId, session, initialAllocated = Number(leaveType.duration) || 0,
}) => {
  let balance = await LeaveBalance.findOne({ employee, leaveType: leaveType._id, year, tenantId }).session(session);
  if (!balance) {
    const yearStart = getISTDayRange(`${year}-01-01`).start;
    const nextYearStart = getISTDayRange(`${year + 1}-01-01`).start;
    const legacyApplications = await LeaveApplication.find({
      employee,
      leaveType: leaveType._id,
      tenantId,
      status: { $in: ['Approved', 'Pending'] },
      startDate: { $lt: nextYearStart },
      endDate: { $gte: yearStart },
    }).select('days status').session(session);
    balance = new LeaveBalance({
      employee,
      leaveType: leaveType._id,
      year,
      allocated: Math.max(0, Number(initialAllocated) || 0),
      used: legacyApplications
        .filter((application) => application.status === 'Approved')
        .reduce((total, application) => total + Number(application.days || 0), 0),
      pending: legacyApplications
        .filter((application) => application.status === 'Pending')
        .reduce((total, application) => total + Number(application.days || 0), 0),
      tenantId,
    });
    await balance.save({ session });
  }
  return balance;
};

export const balanceSummary = (balance) => {
  const carryForwardIsValid = !balance.carryForwardExpiresAt || balance.carryForwardExpiresAt >= new Date();
  const carriedForward = carryForwardIsValid ? Number(balance.carriedForward) || 0 : 0;
  const allocated = Number(balance.allocated) || 0;
  const used = Number(balance.used) || 0;
  const pending = Number(balance.pending) || 0;
  return {
    allocated,
    carriedForward,
    used,
    pending,
    available: Math.max(0, allocated + carriedForward - used - pending),
  };
};

export const isLeaveBalanceNegative = (balance, allocated = balance.allocated, carriedForward = balance.carriedForward) => {
  const carryIsActive = !balance.carryForwardExpiresAt || balance.carryForwardExpiresAt >= new Date();
  return allocated + (carryIsActive ? carriedForward : 0) - balance.used - balance.pending < 0;
};

export const serializeLeaveRequest = async (employeeId, session) => {
  const result = await Employee.updateOne(
    { _id: employeeId, isDeleted: { $ne: true } },
    { $inc: { leaveRequestVersion: 1 } },
    { session }
  );
  if (!result.matchedCount) {
    const error = new Error('Employee is no longer available for leave requests');
    error.statusCode = 409;
    throw error;
  }
};

export const writeLeaveAudit = async ({ AuditLog, user, action, entity, details, tenantId, session }) => (
  AuditLog.create([{
    user: user._id,
    action,
    entity,
    details,
    tenantId,
  }], { session })
);
