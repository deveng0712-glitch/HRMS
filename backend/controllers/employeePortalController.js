import LeaveApplication from '../models/LeaveApplication.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveType from '../models/LeaveType.js';
import AuditLog from '../models/AuditLog.js';
import Attendance from '../models/Attendance.js';
import AttendanceRegularization from '../models/AttendanceRegularization.js';
import Payroll from '../models/Payroll.js';
import mongoose from 'mongoose';
import { getISTDayRange } from '../utils/dateTime.js';
import {
  balanceSummary,
  getOrCreateBalance,
  publishLeaveChange,
  serializeLeaveRequest,
  withLeaveTransaction,
  writeLeaveAudit,
} from '../services/leaveService.js';
import { notifyTenantAdmins } from '../services/notificationService.js';
import { hasPermission } from '../services/permissions.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const getYearRange = (year) => ({
  start: getISTDayRange(`${year}-01-01`).start,
  end: getISTDayRange(`${year + 1}-01-01`).start,
});

const getOverlapDays = (application, yearRange) => {
  const applicationStart = getISTDayRange(application.startDate).start;
  const applicationEnd = getISTDayRange(application.endDate).start;
  const overlapStart = Math.max(applicationStart.getTime(), yearRange.start.getTime());
  const overlapEnd = Math.min(applicationEnd.getTime(), yearRange.end.getTime() - DAY_MS);
  return overlapEnd < overlapStart ? 0 : Math.floor((overlapEnd - overlapStart) / DAY_MS) + 1;
};

const getLeaveBalances = (leaveTypes, approvedApplications, pendingApplications, storedBalances, year) => {
  const yearRange = getYearRange(year);
  return leaveTypes.map((leaveType) => {
    const storedBalance = storedBalances.find((balance) => String(balance.leaveType) === String(leaveType._id));
    const used = storedBalance ? storedBalance.used : approvedApplications
      .filter((application) => String(application.leaveType) === String(leaveType._id))
      .reduce((total, application) => total + getOverlapDays(application, yearRange), 0);
    const pending = storedBalance ? storedBalance.pending : pendingApplications
      .filter((application) => String(application.leaveType) === String(leaveType._id))
      .reduce((total, application) => total + Number(application.days || 0), 0);
    const storedSummary = storedBalance ? balanceSummary(storedBalance) : null;
    const entitlement = storedSummary
      ? storedSummary.allocated + storedSummary.carriedForward
      : Math.max(0, Number(leaveType.duration) || 0);
    return {
      _id: storedBalance?._id,
      leaveType: {
        _id: leaveType._id,
        name: leaveType.name,
        code: leaveType.code,
        isPaid: leaveType.isPaid,
      },
      year,
      createdAt: storedBalance?.createdAt,
      updatedAt: storedBalance?.updatedAt,
      createdAtIST: storedBalance?.createdAtIST,
      updatedAtIST: storedBalance?.updatedAtIST,
      entitlement,
      used,
      pending,
      remaining: Math.max(0, entitlement - used),
      available: storedSummary ? storedSummary.available : Math.max(0, entitlement - used - pending),
    };
  });
};

export const getEmployeePortal = async (req, res) => {
  const employee = await req.employee.populate([
    { path: 'department', select: 'name code' },
    { path: 'designation', select: 'title level' },
  ]);
  const year = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
  }).format(new Date()));
  const yearRange = getYearRange(year);

  const [attendance, attendanceRegularizations, leaveTypes, leaveApplications, approvedApplications, pendingApplications, storedBalances, payroll] = await Promise.all([
    Attendance.find({ employee: employee._id }).sort({ date: -1 }),
    AttendanceRegularization.find({ employee: employee._id, tenantId: employee.tenantId })
      .sort({ date: -1, createdAt: -1 })
      .limit(100),
    LeaveType.find({ tenantId: employee.tenantId, isActive: { $ne: false } }).sort({ name: 1 }),
    LeaveApplication.find({ employee: employee._id })
      .populate('leaveType', 'name code isPaid')
      .sort({ createdAt: -1 }),
    LeaveApplication.find({
      employee: employee._id,
      status: 'Approved',
      startDate: { $lt: yearRange.end },
      endDate: { $gte: yearRange.start },
    }).select('leaveType startDate endDate'),
    LeaveApplication.find({
      employee: employee._id,
      status: 'Pending',
      startDate: { $lt: yearRange.end },
      endDate: { $gte: yearRange.start },
    }).select('leaveType days'),
    LeaveBalance.find({ employee: employee._id, year, tenantId: employee.tenantId }),
    Payroll.find({ employee: employee._id }).sort({ year: -1, createdAt: -1 }),
  ]);
  const canView = (key) => hasPermission(req.user, key, 'view');
  const canViewProfile = canView('employee-profile');
  const canViewAttendance = canView('employee-attendance');
  const canViewLeave = canView('employee-leave');
  const canViewPayroll = canView('employee-payroll');

  res.json({
    success: true,
    data: {
      employee: canViewProfile ? employee : {
        _id: employee._id,
        fullName: employee.fullName,
        employeeCode: employee.employeeCode,
        department: employee.department,
        designation: employee.designation,
      },
      attendance: canViewAttendance ? attendance : [],
      attendanceRegularizations: canViewAttendance ? attendanceRegularizations : [],
      leaveTypes: canViewLeave ? leaveTypes : [],
      leaveApplications: canViewLeave ? leaveApplications : [],
      leaveBalances: canViewLeave
        ? getLeaveBalances(leaveTypes, approvedApplications, pendingApplications, storedBalances, year)
        : [],
      payroll: canViewPayroll ? payroll : [],
    },
  });
};

export const applyForLeave = async (req, res) => {
  const { leaveType: leaveTypeId, startDate: startValue, endDate: endValue, reason } = req.body;
  if (
    !mongoose.isValidObjectId(leaveTypeId)
    || typeof startValue !== 'string'
    || typeof endValue !== 'string'
    || !String(reason || '').trim()
    || String(reason).trim().length > 1000
  ) {
    return res.status(400).json({
      success: false,
      message: 'A valid leave type, dates, and a reason of at most 1000 characters are required',
    });
  }

  const start = getISTDayRange(startValue);
  const end = getISTDayRange(endValue);
  if (Number.isNaN(start.start.getTime()) || Number.isNaN(end.start.getTime()) || end.start < start.start) {
    return res.status(400).json({ success: false, message: 'A valid leave date range is required' });
  }

  const startYear = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
  }).format(start.start));
  const endYear = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
  }).format(end.start));
  if (startYear !== endYear) {
    return res.status(400).json({ success: false, message: 'Leave applications must fall within one calendar year' });
  }
  if (req.body.leaveUnit !== undefined && !['Full Day', 'Half Day'].includes(req.body.leaveUnit)) {
    return res.status(400).json({ success: false, message: 'Leave duration must be Full Day or Half Day' });
  }

  const leaveType = await LeaveType.findOne({
    _id: leaveTypeId,
    tenantId: req.employee.tenantId,
    isActive: { $ne: false },
  });
  if (!leaveType) {
    return res.status(400).json({ success: false, message: 'Selected leave type is unavailable' });
  }

  const leaveUnit = req.body.leaveUnit === 'Half Day' ? 'Half Day' : 'Full Day';
  if (leaveUnit === 'Half Day' && (start.start.getTime() !== end.start.getTime()
    || !['Morning', 'Afternoon'].includes(req.body.halfDayPeriod))) {
    return res.status(400).json({ success: false, message: 'A half-day request must be for one day and select Morning or Afternoon' });
  }
  const days = leaveUnit === 'Half Day' ? 0.5 : Math.floor((end.start.getTime() - start.start.getTime()) / DAY_MS) + 1;
  const endOfLeave = new Date(end.end.getTime() - 1);
  if (leaveType.maxDaysPerRequest > 0 && days > leaveType.maxDaysPerRequest) {
    return res.status(400).json({ success: false, message: `This leave type allows a maximum of ${leaveType.maxDaysPerRequest} day(s) per request` });
  }

  try {
    const application = await withLeaveTransaction(async (session) => {
      await serializeLeaveRequest(req.employee._id, session);
      const overlap = await LeaveApplication.exists({
        employee: req.employee._id,
        tenantId: req.employee.tenantId,
        status: { $in: ['Pending', 'Approved'] },
        startDate: { $lte: endOfLeave },
        endDate: { $gte: start.start },
      }).session(session);
      if (overlap) {
        const error = new Error('You already have a pending or approved leave request overlapping these dates');
        error.statusCode = 409;
        throw error;
      }
      const balance = await getOrCreateBalance({
        employee: req.employee._id, leaveType, year: startYear, tenantId: req.employee.tenantId, session,
      });
      const available = balanceSummary(balance).available;
      if (days > available) {
        const error = new Error(`This application exceeds your ${startYear} balance of ${available} day(s) for ${leaveType.name}.`);
        error.statusCode = 400;
        throw error;
      }
      balance.pending += days;
      await balance.save({ session });
      const [created] = await LeaveApplication.create([{
        employee: req.employee._id,
        leaveType: leaveType._id,
        startDate: start.start,
        endDate: endOfLeave,
        days,
        leaveUnit,
        halfDayPeriod: leaveUnit === 'Half Day' ? req.body.halfDayPeriod : null,
        reason: String(reason).trim(),
        tenantId: req.employee.tenantId,
      }], { session });
      return created;
    });
    await application.populate('leaveType', 'name code isPaid');
    await notifyTenantAdmins({
      io: req.app.get('io'), tenantId: req.employee.tenantId, excludeUserId: req.user._id,
      title: 'Leave request submitted',
      message: `${req.employee.fullName} submitted a ${days}-day ${application.leaveType.name} leave request.`,
    });
    publishLeaveChange(req.app.get('io'), req.employee.tenantId);
    res.status(201).json({ success: true, data: application });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    throw error;
  }
};

export const cancelLeaveApplication = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'A valid leave application ID is required' });
  }

  try {
    const application = await withLeaveTransaction(async (session) => {
      const item = await LeaveApplication.findOne({
        _id: req.params.id, employee: req.employee._id, status: 'Pending',
      }).session(session);
      if (!item) {
        const error = new Error('Pending leave application not found for your employee account');
        error.statusCode = 404;
        throw error;
      }
      const leaveType = await LeaveType.findOne({ _id: item.leaveType, tenantId: req.employee.tenantId }).session(session);
      if (!leaveType) {
        const error = new Error('Leave type for this application no longer exists');
        error.statusCode = 409;
        throw error;
      }
      const year = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(item.startDate));
      const balance = await getOrCreateBalance({
        employee: req.employee._id, leaveType, year, tenantId: req.employee.tenantId, session,
      });
      if (balance.pending < item.days) {
        const error = new Error('Leave balance does not contain the pending reservation to release');
        error.statusCode = 409;
        throw error;
      }
      balance.pending -= item.days;
      item.status = 'Cancelled';
      item.statusUpdatedAt = new Date();
      await Promise.all([balance.save({ session }), item.save({ session })]);
      await writeLeaveAudit({
        AuditLog, user: req.user, action: 'CANCEL_LEAVE_REQUEST', entity: 'LeaveApplication',
        details: { application: item._id, employee: req.employee._id, days: item.days }, tenantId: req.employee.tenantId, session,
      });
      return item;
    });
    await application.populate('leaveType', 'name code isPaid');
    await notifyTenantAdmins({
      io: req.app.get('io'), tenantId: req.employee.tenantId, excludeUserId: req.user._id,
      title: 'Leave request cancelled',
      message: `${req.employee.fullName} cancelled a ${application.leaveType.name} leave request.`,
      type: 'warning',
    });
    publishLeaveChange(req.app.get('io'), req.employee.tenantId);
    res.json({ success: true, data: application });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    throw error;
  }
};

