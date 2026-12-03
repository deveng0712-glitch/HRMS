import mongoose from 'mongoose';
import Employee from '../models/Employee.js';
import Department from '../models/Department.js';
import LeaveAllocation from '../models/LeaveAllocation.js';
import LeaveAllocationBatch from '../models/LeaveAllocationBatch.js';
import LeaveApplication from '../models/LeaveApplication.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveType from '../models/LeaveType.js';
import AuditLog from '../models/AuditLog.js';
import { getISTDayRange } from '../utils/dateTime.js';
import {
  balanceSummary,
  currentLeaveYear,
  getOrCreateBalance,
  isLeaveBalanceNegative,
  publishLeaveChange,
  serializeLeaveRequest,
  withLeaveTransaction,
  writeLeaveAudit,
} from '../services/leaveService.js';
import {
  notifyEmployee,
  notifyEmployees,
  notifyTenantAdmins,
  notifyTenantEmployees,
} from '../services/notificationService.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const pageOptions = (query) => ({
  page: Math.max(1, Number.parseInt(query.page, 10) || 1),
  limit: Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 25)),
});
const idIsValid = (id) => mongoose.isValidObjectId(id);
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const badRequest = (res, message) => res.status(400).json({ success: false, message });
const tenantIdFor = (req) => req.user.tenantId || 'default';
const parseNumber = (value) => Number.isFinite(Number(value)) ? Number(value) : NaN;
const assertYear = (year) => Number.isInteger(year) && year >= 2000 && year <= 9999;
const isLeaveQuantity = (value) => Number.isFinite(value) && Number.isInteger(value * 2);
const booleanFieldsAreValid = (body, keys) => keys.every((key) => body[key] === undefined || typeof body[key] === 'boolean');

export const getLeaveTypes = async (req, res) => {
  const items = await LeaveType.find({ tenantId: tenantIdFor(req) }).sort({ name: 1 });
  res.json({ success: true, data: items });
};

export const getLeaveOptions = async (req, res) => {
  const tenantId = tenantIdFor(req);
  const [employees, departments] = await Promise.all([
    Employee.find({
      tenantId,
      isDeleted: { $ne: true },
      employmentStatus: { $nin: ['Inactive', 'Terminated'] },
    }).select('fullName employeeCode department').sort({ fullName: 1 }),
    Department.find({ tenantId, isActive: { $ne: false } }).select('name').sort({ name: 1 }),
  ]);
  res.json({ success: true, data: { employees, departments } });
};

export const createLeaveType = async (req, res) => {
  const { name, code, duration } = req.body;
  const annualAllocation = parseNumber(duration);
  const maxCarryForward = req.body.maxCarryForward === undefined ? 0 : parseNumber(req.body.maxCarryForward);
  const carryForwardExpiryMonths = req.body.carryForwardExpiryMonths === undefined ? 12 : parseNumber(req.body.carryForwardExpiryMonths);
  const maxDaysPerRequest = req.body.maxDaysPerRequest === undefined ? 0 : parseNumber(req.body.maxDaysPerRequest);
  if (!String(name || '').trim() || !/^[A-Za-z0-9_-]{2,12}$/.test(String(code || '').trim())
    || !isLeaveQuantity(annualAllocation) || annualAllocation < 0
    || !booleanFieldsAreValid(req.body, ['isPaid', 'isActive', 'carryForward'])) {
    return badRequest(res, 'A name, 2-12 character code, and non-negative annual allocation are required');
  }
  if (!isLeaveQuantity(maxCarryForward) || maxCarryForward < 0
    || !Number.isInteger(carryForwardExpiryMonths) || carryForwardExpiryMonths < 1 || carryForwardExpiryMonths > 12
    || !isLeaveQuantity(maxDaysPerRequest) || maxDaysPerRequest < 0) {
    return badRequest(res, 'Carry-forward and request-limit policy values are invalid');
  }
  const item = await LeaveType.create({
    name: String(name).trim(),
    code: String(code).trim().toUpperCase(),
    duration: annualAllocation,
    isPaid: req.body.isPaid !== false,
    description: String(req.body.description || '').trim(),
    isActive: req.body.isActive !== false,
    carryForward: req.body.carryForward === true,
    maxCarryForward,
    carryForwardExpiryMonths,
    maxDaysPerRequest,
    tenantId: tenantIdFor(req),
  });
  await writeLeaveAudit({
    AuditLog, user: req.user, action: 'CREATE', entity: 'LeaveType',
    details: { leaveType: item._id, code: item.code }, tenantId: tenantIdFor(req),
  });
  await Promise.all([
    notifyTenantEmployees({
      io: req.app.get('io'), tenantId: tenantIdFor(req),
      title: 'Leave policy updated', message: `${item.name} is now available as a leave type.`,
    }),
    notifyTenantAdmins({
      io: req.app.get('io'), tenantId: tenantIdFor(req), excludeUserId: req.user._id,
      title: 'Leave type created', message: `${item.name} was added as a leave type.`,
    }),
  ]);
  publishLeaveChange(req.app.get('io'), tenantIdFor(req));
  res.status(201).json({ success: true, data: item });
};

export const updateLeaveType = async (req, res) => {
  if (!idIsValid(req.params.id)) return badRequest(res, 'A valid leave type ID is required');
  const changes = {};
  const { name, code, duration, isPaid, description, isActive, carryForward,
    maxCarryForward, carryForwardExpiryMonths, maxDaysPerRequest } = req.body;
  if (!booleanFieldsAreValid(req.body, ['isPaid', 'isActive', 'carryForward'])) {
    return badRequest(res, 'Leave type boolean fields must be true or false');
  }
  if (name !== undefined) changes.name = String(name).trim();
  if (code !== undefined) changes.code = String(code).trim().toUpperCase();
  if (duration !== undefined) changes.duration = parseNumber(duration);
  if (isPaid !== undefined) changes.isPaid = Boolean(isPaid);
  if (description !== undefined) changes.description = String(description).trim();
  if (isActive !== undefined) changes.isActive = Boolean(isActive);
  if (carryForward !== undefined) changes.carryForward = Boolean(carryForward);
  if (maxCarryForward !== undefined) changes.maxCarryForward = parseNumber(maxCarryForward);
  if (carryForwardExpiryMonths !== undefined) changes.carryForwardExpiryMonths = parseNumber(carryForwardExpiryMonths);
  if (maxDaysPerRequest !== undefined) changes.maxDaysPerRequest = parseNumber(maxDaysPerRequest);
  if ((changes.name !== undefined && !changes.name)
    || (changes.code !== undefined && !/^[A-Z0-9_-]{2,12}$/.test(changes.code))
    || ['duration', 'maxCarryForward', 'carryForwardExpiryMonths', 'maxDaysPerRequest']
      .some((key) => changes[key] !== undefined
        && (!(key === 'carryForwardExpiryMonths' ? Number.isInteger(changes[key]) : isLeaveQuantity(changes[key]))
          || changes[key] < (key === 'carryForwardExpiryMonths' ? 1 : 0)))
    || (changes.carryForwardExpiryMonths !== undefined && changes.carryForwardExpiryMonths > 12)) {
    return badRequest(res, 'Leave type fields are invalid');
  }
  const item = await LeaveType.findOneAndUpdate(
    { _id: req.params.id, tenantId: tenantIdFor(req) },
    { $set: changes },
    { returnDocument: 'after', runValidators: true }
  );
  if (!item) return res.status(404).json({ success: false, message: 'Leave type not found' });
  await writeLeaveAudit({
    AuditLog, user: req.user, action: 'UPDATE', entity: 'LeaveType',
    details: { leaveType: item._id, changes }, tenantId: tenantIdFor(req),
  });
  await Promise.all([
    notifyTenantEmployees({
      io: req.app.get('io'), tenantId: tenantIdFor(req),
      title: 'Leave policy updated', message: `${item.name} leave policy was updated.`,
    }),
    notifyTenantAdmins({
      io: req.app.get('io'), tenantId: tenantIdFor(req), excludeUserId: req.user._id,
      title: 'Leave type updated', message: `${item.name} leave policy was updated.`,
    }),
  ]);
  publishLeaveChange(req.app.get('io'), tenantIdFor(req));
  res.json({ success: true, data: item });
};

export const deleteLeaveType = async (req, res) => {
  if (!idIsValid(req.params.id)) return badRequest(res, 'A valid leave type ID is required');
  const type = await LeaveType.findOne({ _id: req.params.id, tenantId: tenantIdFor(req) });
  if (!type) return res.status(404).json({ success: false, message: 'Leave type not found' });
  const hasHistory = await Promise.all([
    LeaveApplication.exists({ leaveType: type._id, tenantId: tenantIdFor(req) }),
    LeaveBalance.exists({ leaveType: type._id, tenantId: tenantIdFor(req) }),
    LeaveAllocation.exists({ leaveType: type._id, tenantId: tenantIdFor(req) }),
  ]);
  if (hasHistory.some(Boolean)) {
    return res.status(409).json({ success: false, message: 'Leave type has history or balances; deactivate it instead of deleting it.' });
  }
  await type.deleteOne();
  await writeLeaveAudit({
    AuditLog, user: req.user, action: 'DELETE', entity: 'LeaveType',
    details: { leaveType: type._id, code: type.code }, tenantId: tenantIdFor(req),
  });
  await Promise.all([
    notifyTenantEmployees({
      io: req.app.get('io'), tenantId: tenantIdFor(req),
      title: 'Leave policy updated', message: `${type.name} is no longer available as a leave type.`,
      type: 'warning',
    }),
    notifyTenantAdmins({
      io: req.app.get('io'), tenantId: tenantIdFor(req), excludeUserId: req.user._id,
      title: 'Leave type deleted', message: `${type.name} leave type was deleted.`,
      type: 'warning',
    }),
  ]);
  publishLeaveChange(req.app.get('io'), tenantIdFor(req));
  res.json({ success: true, message: 'Leave type deleted' });
};

export const getLeaveApplications = async (req, res) => {
  const { page, limit } = pageOptions(req.query);
  const filter = { tenantId: tenantIdFor(req) };
  if (req.query.status && !['Pending', 'Approved', 'Rejected', 'Cancelled'].includes(req.query.status)) {
    return badRequest(res, 'Application status filter is invalid');
  }
  if (req.query.employeeId && !idIsValid(req.query.employeeId)) return badRequest(res, 'Employee ID filter is invalid');
  if (req.query.leaveType && !idIsValid(req.query.leaveType)) return badRequest(res, 'Leave type filter is invalid');
  if (req.query.status) filter.status = req.query.status;
  if (req.query.employeeId) filter.employee = req.query.employeeId;
  if (req.query.leaveType) filter.leaveType = req.query.leaveType;
  if (req.query.year && !assertYear(Number(req.query.year))) return badRequest(res, 'Year filter is invalid');
  if (req.query.year) {
    const start = getISTDayRange(`${Number(req.query.year)}-01-01`).start;
    const end = getISTDayRange(`${Number(req.query.year) + 1}-01-01`).start;
    filter.startDate = { $lt: end };
    filter.endDate = { $gte: start };
  }
  const search = String(req.query.search || '').trim();
  if (search) {
    const matchingEmployees = await Employee.find({
      tenantId: tenantIdFor(req),
      $or: [
        { fullName: { $regex: escapeRegex(search), $options: 'i' } },
        { employeeCode: { $regex: escapeRegex(search), $options: 'i' } },
      ],
    }).select('_id');
    filter.employee = { $in: matchingEmployees.map((employee) => employee._id) };
  }
  const [items, total] = await Promise.all([
    LeaveApplication.find(filter)
      .populate('employee', 'fullName employeeCode department')
      .populate('leaveType', 'name code isPaid')
      .populate('approver', 'name email')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    LeaveApplication.countDocuments(filter),
  ]);
  res.json({ success: true, data: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

export const createLeaveApplication = async (req, res) => {
  const { employee: employeeId, leaveType: leaveTypeId, startDate: startValue, endDate: endValue, reason } = req.body;
  if (!idIsValid(employeeId) || !idIsValid(leaveTypeId) || typeof startValue !== 'string'
    || typeof endValue !== 'string' || !String(reason || '').trim() || String(reason).trim().length > 1000) {
    return badRequest(res, 'Employee, leave type, dates, and a reason of at most 1000 characters are required');
  }
  const start = getISTDayRange(startValue);
  const end = getISTDayRange(endValue);
  if (Number.isNaN(start.start.getTime()) || Number.isNaN(end.start.getTime()) || end.start < start.start) {
    return badRequest(res, 'A valid leave date range is required');
  }
  const startYear = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(start.start));
  const endYear = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(end.start));
  if (startYear !== endYear) return badRequest(res, 'Leave applications must fall within one calendar year');
  if (req.body.leaveUnit !== undefined && !['Full Day', 'Half Day'].includes(req.body.leaveUnit)) {
    return badRequest(res, 'Leave duration must be Full Day or Half Day');
  }
  const leaveUnit = req.body.leaveUnit === 'Half Day' ? 'Half Day' : 'Full Day';
  if (leaveUnit === 'Half Day' && start.start.getTime() !== end.start.getTime()) {
    return badRequest(res, 'Half-day leave must be for a single day');
  }
  if (leaveUnit === 'Half Day' && !['Morning', 'Afternoon'].includes(req.body.halfDayPeriod)) {
    return badRequest(res, 'Select Morning or Afternoon for a half-day request');
  }
  const days = leaveUnit === 'Half Day' ? 0.5 : Math.floor((end.start - start.start) / DAY_MS) + 1;
  const endOfLeave = new Date(end.end.getTime() - 1);
  const tenantId = tenantIdFor(req);
  const [employee, leaveType] = await Promise.all([
    Employee.findOne({ _id: employeeId, tenantId, isDeleted: { $ne: true }, employmentStatus: { $nin: ['Inactive', 'Terminated'] } }),
    LeaveType.findOne({ _id: leaveTypeId, tenantId, isActive: { $ne: false } }),
  ]);
  if (!employee || !leaveType) return badRequest(res, 'Selected employee or leave type is unavailable');
  if (leaveType.maxDaysPerRequest > 0 && days > leaveType.maxDaysPerRequest) {
    return badRequest(res, `This leave type allows a maximum of ${leaveType.maxDaysPerRequest} day(s) per request`);
  }
  try {
    const application = await withLeaveTransaction(async (session) => {
      await serializeLeaveRequest(employee._id, session);
      const overlap = await LeaveApplication.exists({
        employee: employee._id,
        tenantId,
        status: { $in: ['Pending', 'Approved'] },
        startDate: { $lte: endOfLeave },
        endDate: { $gte: start.start },
      }).session(session);
      if (overlap) {
        const error = new Error('You already have a pending or approved leave request overlapping these dates');
        error.statusCode = 409;
        throw error;
      }
      const balance = await getOrCreateBalance({ employee: employee._id, leaveType, year: startYear, tenantId, session });
      if (balanceSummary(balance).available < days) {
        const error = new Error(`Insufficient balance. ${balanceSummary(balance).available} day(s) are available.`);
        error.statusCode = 400;
        throw error;
      }
      balance.pending += days;
      await balance.save({ session });
      const [created] = await LeaveApplication.create([{
        employee: employee._id,
        leaveType: leaveType._id,
        startDate: start.start,
        endDate: endOfLeave,
        days,
        leaveUnit,
        halfDayPeriod: leaveUnit === 'Half Day' ? req.body.halfDayPeriod : null,
        reason: String(reason).trim(),
        tenantId,
      }], { session });
      await writeLeaveAudit({
        AuditLog, user: req.user, action: 'CREATE_LEAVE_REQUEST', entity: 'LeaveApplication',
        details: { application: created._id, employee: employee._id, leaveType: leaveType._id, days },
        tenantId, session,
      });
      return created;
    });
    await application.populate('leaveType', 'name code isPaid');
    await Promise.all([
      notifyEmployee({
        io: req.app.get('io'), employee, tenantId, title: 'Leave request submitted',
        message: `A ${application.days}-day ${application.leaveType.name} leave request was submitted for review.`,
      }),
      notifyTenantAdmins({
        io: req.app.get('io'), tenantId, excludeUserId: req.user._id,
        title: 'Leave request submitted',
        message: `${employee.fullName} submitted a ${application.days}-day ${application.leaveType.name} leave request.`,
      }),
    ]);
    publishLeaveChange(req.app.get('io'), tenantId);
    res.status(201).json({ success: true, data: application });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    throw error;
  }
};

export const updateLeaveStatus = async (req, res) => {
  if (!idIsValid(req.params.id)) return badRequest(res, 'A valid leave application ID is required');
  const { status, remarks = '' } = req.body;
  if (!['Approved', 'Rejected', 'Cancelled'].includes(status)
    || typeof remarks !== 'string' || !remarks.trim() || remarks.length > 1000) {
    return badRequest(res, 'A valid status and non-empty remarks of at most 1000 characters are required');
  }
  const tenantId = tenantIdFor(req);
  try {
    const application = await withLeaveTransaction(async (session) => {
      const item = await LeaveApplication.findOne({ _id: req.params.id, tenantId }).session(session);
      if (!item) {
        const error = new Error('Leave application not found');
        error.statusCode = 404;
        throw error;
      }
      const from = item.status;
      const validTransition = (from === 'Pending' && ['Approved', 'Rejected', 'Cancelled'].includes(status))
        || (from === 'Approved' && status === 'Cancelled');
      if (!validTransition) {
        const error = new Error(`Cannot change leave from ${from} to ${status}`);
        error.statusCode = 409;
        throw error;
      }
      const leaveType = await LeaveType.findOne({ _id: item.leaveType, tenantId }).session(session);
      if (!leaveType) {
        const error = new Error('Leave type for this application no longer exists');
        error.statusCode = 409;
        throw error;
      }
      const year = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(item.startDate));
      const balance = await getOrCreateBalance({ employee: item.employee, leaveType, year, tenantId, session });
      if (from === 'Approved') {
        if (balance.used < item.days) {
          const error = new Error('Leave balance does not contain the approved deduction to restore');
          error.statusCode = 409;
          throw error;
        }
        balance.used -= item.days;
      } else {
        if (balance.pending < item.days) {
          const error = new Error('Leave balance does not contain the pending reservation to release');
          error.statusCode = 409;
          throw error;
        }
        balance.pending -= item.days;
        if (status === 'Approved') balance.used += item.days;
      }
      const statusChangedAt = new Date();
      item.status = status;
      item.remarks = String(remarks).trim();
      item.approver = req.user._id;
      item.statusUpdatedAt = statusChangedAt;
      if (status === 'Approved') item.approvedAt = statusChangedAt;
      if (status === 'Rejected') item.rejectedAt = statusChangedAt;
      await balance.save({ session });
      await item.save({ session });
      await writeLeaveAudit({
        AuditLog, user: req.user, action: `LEAVE_${status.toUpperCase()}`, entity: 'LeaveApplication',
        details: { application: item._id, employee: item.employee, leaveType: item.leaveType, days: item.days, from, to: status, remarks: item.remarks },
        tenantId, session,
      });
      return item;
    });
    await application.populate([
      { path: 'employee', select: 'fullName employeeCode user' },
      { path: 'leaveType', select: 'name code isPaid' },
      { path: 'approver', select: 'name email' },
    ]);
    await notifyEmployee({
      io: req.app.get('io'), employee: application.employee, tenantId,
      title: `Leave request ${status.toLowerCase()}`,
      message: `Your ${application.leaveType.name} leave request was ${status.toLowerCase()}${application.remarks ? `: ${application.remarks}` : '.'}`,
      type: status === 'Approved' ? 'success' : status === 'Rejected' ? 'warning' : 'info',
    });
    publishLeaveChange(req.app.get('io'), tenantId);
    res.json({ success: true, data: application });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    throw error;
  }
};

export const getLeaveBalances = async (req, res) => {
  const { page, limit } = pageOptions(req.query);
  const filter = { tenantId: tenantIdFor(req) };
  if (req.query.year && !assertYear(Number(req.query.year))) return badRequest(res, 'Year filter is invalid');
  if (req.query.employeeId && !idIsValid(req.query.employeeId)) return badRequest(res, 'Employee ID filter is invalid');
  if (req.query.leaveType && !idIsValid(req.query.leaveType)) return badRequest(res, 'Leave type filter is invalid');
  if (req.query.year) filter.year = Number(req.query.year);
  if (req.query.employeeId) filter.employee = req.query.employeeId;
  if (req.query.leaveType) filter.leaveType = req.query.leaveType;
  const search = String(req.query.search || '').trim();
  if (search) {
    const employees = await Employee.find({
      tenantId: tenantIdFor(req),
      $or: [
        { fullName: { $regex: escapeRegex(search), $options: 'i' } },
        { employeeCode: { $regex: escapeRegex(search), $options: 'i' } },
      ],
    }).select('_id');
    filter.employee = { $in: employees.map(({ _id }) => _id) };
  }
  const [balances, total] = await Promise.all([
    LeaveBalance.find(filter)
      .populate('employee', 'fullName employeeCode department')
      .populate('leaveType', 'name code isPaid')
      .sort({ year: -1, updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    LeaveBalance.countDocuments(filter),
  ]);
  const items = balances.map((balance) => ({ ...balance.toJSON(), ...balanceSummary(balance) }));
  res.json({ success: true, data: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

const resolveEmployees = async ({ employeeIds, departmentIds, allEmployees, tenantId, session }) => {
  let filter = { tenantId, isDeleted: { $ne: true }, employmentStatus: { $nin: ['Inactive', 'Terminated'] } };
  if (Array.isArray(employeeIds) && employeeIds.length) {
    if (employeeIds.some((id) => !idIsValid(id))) throw Object.assign(new Error('Employee IDs must be valid'), { statusCode: 400 });
    filter._id = { $in: [...new Set(employeeIds.map(String))] };
  } else if (Array.isArray(departmentIds) && departmentIds.length) {
    if (departmentIds.some((id) => !idIsValid(id))) throw Object.assign(new Error('Department IDs must be valid'), { statusCode: 400 });
    const validDepartments = await Department.find({ _id: { $in: departmentIds }, tenantId }).session(session).select('_id');
    if (validDepartments.length !== new Set(departmentIds.map(String)).size) {
      throw Object.assign(new Error('One or more departments are unavailable'), { statusCode: 400 });
    }
    filter.department = { $in: validDepartments.map(({ _id }) => _id) };
  } else if (!allEmployees) {
    throw Object.assign(new Error('Select employees, departments, or all employees'), { statusCode: 400 });
  }
  const employees = await Employee.find(filter).session(session).select('_id');
  if (Array.isArray(employeeIds) && employeeIds.length
    && employees.length !== new Set(employeeIds.map(String)).size) {
    throw Object.assign(new Error('One or more selected employees are unavailable'), { statusCode: 400 });
  }
  if (!employees.length) throw Object.assign(new Error('No active employees match the allocation'), { statusCode: 400 });
  if (employees.length > 2000) throw Object.assign(new Error('Bulk allocation is limited to 2,000 employees per transaction'), { statusCode: 400 });
  return employees;
};

export const createLeaveAllocation = async (req, res) => {
  const { leaveType: leaveTypeId, year, amount, reason = '', batchKey } = req.body;
  const allocationYear = Number(year);
  const allocationAmount = parseNumber(amount);
  if (!idIsValid(leaveTypeId) || !assertYear(allocationYear) || !isLeaveQuantity(allocationAmount) || allocationAmount === 0
    || Math.abs(allocationAmount) > 365 || String(reason).length > 1000) {
    return badRequest(res, 'Valid leave type, year, non-zero amount (up to 365 days), and reason are required');
  }
  if (typeof batchKey !== 'string' || batchKey.length < 8 || batchKey.length > 100) {
    return badRequest(res, 'Batch key must contain between 8 and 100 characters');
  }
  const tenantId = tenantIdFor(req);
  try {
    const items = await withLeaveTransaction(async (session) => {
      const leaveType = await LeaveType.findOne({ _id: leaveTypeId, tenantId }).session(session);
      if (!leaveType) throw Object.assign(new Error('Leave type not found'), { statusCode: 404 });
      const employees = await resolveEmployees({ ...req.body, tenantId, session });
      await LeaveAllocationBatch.create([{
        batchKey,
        leaveType: leaveType._id,
        year: allocationYear,
        amount: allocationAmount,
        employees: employees.map(({ _id }) => _id),
        performedBy: req.user._id,
        tenantId,
      }], { session });
      const created = [];
      for (const employee of employees) {
        const balance = await getOrCreateBalance({
          employee: employee._id, leaveType, year: allocationYear, tenantId, session, initialAllocated: 0,
        });
        const nextAllocated = balance.allocated + allocationAmount;
        if (nextAllocated < 0 || isLeaveBalanceNegative(balance, nextAllocated)) {
          throw Object.assign(new Error(`Allocation would make ${employee._id}'s balance negative`), { statusCode: 409 });
        }
        balance.allocated = nextAllocated;
        await balance.save({ session });
        const [allocation] = await LeaveAllocation.create([{
          employee: employee._id,
          leaveType: leaveType._id,
          year: allocationYear,
          amount: allocationAmount,
          reason: String(reason).trim(),
          source: employees.length > 1 ? 'Bulk' : 'Manual',
          performedBy: req.user._id,
          batchKey: batchKey || undefined,
          tenantId,
        }], { session });
        created.push(allocation);
      }
      await writeLeaveAudit({
        AuditLog, user: req.user, action: 'ALLOCATE_LEAVE', entity: 'LeaveBalance',
        details: { leaveType: leaveType._id, year: allocationYear, amount: allocationAmount, employeeCount: created.length, batchKey },
        tenantId, session,
      });
      return created;
    });
    const employees = await Employee.find({ _id: { $in: items.map(({ employee }) => employee) }, tenantId })
      .select('user');
    const leaveType = await LeaveType.findOne({ _id: leaveTypeId, tenantId }).select('name');
    await Promise.all([
      notifyEmployees({
        io: req.app.get('io'), employees, tenantId, title: 'Leave balance allocated',
        message: `${allocationAmount} day(s) of ${leaveType?.name || 'leave'} were allocated for ${allocationYear}.`,
        type: allocationAmount < 0 ? 'warning' : 'success',
      }),
      notifyTenantAdmins({
        io: req.app.get('io'), tenantId, excludeUserId: req.user._id,
        title: 'Leave balances allocated',
        message: `${allocationAmount} day(s) were allocated to ${items.length} employee(s) for ${allocationYear}.`,
      }),
    ]);
    publishLeaveChange(req.app.get('io'), tenantId);
    res.status(201).json({ success: true, data: items, message: `Allocated leave to ${items.length} employee(s)` });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    if (error.code === 11000) return res.status(409).json({ success: false, message: 'This allocation batch was already processed' });
    throw error;
  }
};

export const getLeaveAllocations = async (req, res) => {
  const { page, limit } = pageOptions(req.query);
  const filter = { tenantId: tenantIdFor(req) };
  if (req.query.employeeId && !idIsValid(req.query.employeeId)) return badRequest(res, 'Employee ID filter is invalid');
  if (req.query.leaveType && !idIsValid(req.query.leaveType)) return badRequest(res, 'Leave type filter is invalid');
  if (req.query.year && !assertYear(Number(req.query.year))) return badRequest(res, 'Year filter is invalid');
  if (req.query.employeeId) filter.employee = req.query.employeeId;
  if (req.query.leaveType) filter.leaveType = req.query.leaveType;
  if (req.query.year) filter.year = Number(req.query.year);
  const [items, total] = await Promise.all([
    LeaveAllocation.find(filter)
      .populate('employee', 'fullName employeeCode')
      .populate('leaveType', 'name code')
      .populate('performedBy', 'name')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    LeaveAllocation.countDocuments(filter),
  ]);
  res.json({ success: true, data: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

export const updateLeaveAllocation = async (req, res) => {
  if (!idIsValid(req.params.id)) return badRequest(res, 'A valid allocation ID is required');
  const amount = parseNumber(req.body.amount);
  const reason = String(req.body.reason || '');
  if (!isLeaveQuantity(amount) || amount === 0 || Math.abs(amount) > 365 || reason.length > 1000) {
    return badRequest(res, 'A non-zero amount (up to 365 days) and reason of at most 1000 characters are required');
  }
  const tenantId = tenantIdFor(req);
  try {
    const allocation = await withLeaveTransaction(async (session) => {
      const item = await LeaveAllocation.findOne({ _id: req.params.id, tenantId }).session(session);
      if (!item) throw Object.assign(new Error('Allocation not found'), { statusCode: 404 });
      const balance = await LeaveBalance.findOne({
        employee: item.employee, leaveType: item.leaveType, year: item.year, tenantId,
      }).session(session);
      if (!balance) throw Object.assign(new Error('Leave balance for this allocation was not found'), { statusCode: 409 });
      const field = item.source === 'Carry Forward' ? 'carriedForward' : 'allocated';
      const newValue = balance[field] - item.amount + amount;
      const newAllocated = field === 'allocated' ? newValue : balance.allocated;
      const newCarryForward = field === 'carriedForward' ? newValue : balance.carriedForward;
      if (newValue < 0 || isLeaveBalanceNegative(balance, newAllocated, newCarryForward)) {
        throw Object.assign(new Error('Update would make the employee balance negative'), { statusCode: 409 });
      }
      balance[field] = newValue;
      await balance.save({ session });
      item.amount = amount;
      item.reason = reason.trim();
      await item.save({ session });
      await writeLeaveAudit({
        AuditLog, user: req.user, action: 'UPDATE_ALLOCATION', entity: 'LeaveAllocation',
        details: { allocation: item._id, amount }, tenantId, session,
      });
      return item;
    });
    const [employee, leaveType] = await Promise.all([
      Employee.findOne({ _id: allocation.employee, tenantId }).select('user'),
      LeaveType.findOne({ _id: allocation.leaveType, tenantId }).select('name'),
    ]);
    await Promise.all([
      notifyEmployee({
        io: req.app.get('io'), employee, tenantId, title: 'Leave allocation updated',
        message: `Your ${leaveType?.name || 'leave'} allocation for ${allocation.year} was changed to ${amount} day(s).`,
        type: amount < 0 ? 'warning' : 'success',
      }),
      notifyTenantAdmins({
        io: req.app.get('io'), tenantId, excludeUserId: req.user._id,
        title: 'Leave allocation updated', message: `A ${leaveType?.name || 'leave'} allocation was updated.`,
      }),
    ]);
    publishLeaveChange(req.app.get('io'), tenantId);
    res.json({ success: true, data: allocation });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    throw error;
  }
};

export const deleteLeaveAllocation = async (req, res) => {
  if (!idIsValid(req.params.id)) return badRequest(res, 'A valid allocation ID is required');
  const tenantId = tenantIdFor(req);
  try {
    const allocation = await withLeaveTransaction(async (session) => {
      const item = await LeaveAllocation.findOne({ _id: req.params.id, tenantId }).session(session);
      if (!item) throw Object.assign(new Error('Allocation not found'), { statusCode: 404 });
      const balance = await LeaveBalance.findOne({
        employee: item.employee, leaveType: item.leaveType, year: item.year, tenantId,
      }).session(session);
      const field = item.source === 'Carry Forward' ? 'carriedForward' : 'allocated';
      const allocated = balance && field === 'allocated' ? balance.allocated - item.amount : balance?.allocated;
      const carriedForward = balance && field === 'carriedForward'
        ? balance.carriedForward - item.amount
        : balance?.carriedForward;
      if (!balance || balance[field] - item.amount < 0 || isLeaveBalanceNegative(balance, allocated, carriedForward)) {
        throw Object.assign(new Error('Allocation cannot be removed without creating a negative balance'), { statusCode: 409 });
      }
      balance[field] -= item.amount;
      await balance.save({ session });
      await item.deleteOne({ session });
      await writeLeaveAudit({
        AuditLog, user: req.user, action: 'DELETE_ALLOCATION', entity: 'LeaveAllocation',
        details: { allocation: item._id, amount: item.amount }, tenantId, session,
      });
      return item;
    });
    const [employee, leaveType] = await Promise.all([
      Employee.findOne({ _id: allocation.employee, tenantId }).select('user'),
      LeaveType.findOne({ _id: allocation.leaveType, tenantId }).select('name'),
    ]);
    await Promise.all([
      notifyEmployee({
        io: req.app.get('io'), employee, tenantId, title: 'Leave allocation removed',
        message: `${allocation.amount} day(s) of your ${leaveType?.name || 'leave'} allocation for ${allocation.year} were removed.`,
        type: 'warning',
      }),
      notifyTenantAdmins({
        io: req.app.get('io'), tenantId, excludeUserId: req.user._id,
        title: 'Leave allocation removed', message: `A ${leaveType?.name || 'leave'} allocation was removed.`,
        type: 'warning',
      }),
    ]);
    publishLeaveChange(req.app.get('io'), tenantId);
    res.json({ success: true, message: 'Allocation removed and balance adjusted' });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    throw error;
  }
};

export const adjustLeaveBalance = async (req, res) => {
  const { amount, reason = '' } = req.body;
  const adjustment = parseNumber(amount);
  if (!isLeaveQuantity(adjustment) || adjustment === 0 || Math.abs(adjustment) > 365 || String(reason).trim().length > 1000) {
    return badRequest(res, 'A non-zero adjustment up to 365 days and reason are required');
  }
  const tenantId = tenantIdFor(req);
  try {
    const allocation = await withLeaveTransaction(async (session) => {
      const balance = await LeaveBalance.findOne({
        _id: req.params.id, tenantId,
      }).session(session);
      if (!balance) throw Object.assign(new Error('Leave balance not found'), { statusCode: 404 });
      const next = balance.allocated + adjustment;
      if (next < 0 || isLeaveBalanceNegative(balance, next)) {
        throw Object.assign(new Error('Adjustment would create a negative balance'), { statusCode: 409 });
      }
      balance.allocated = next;
      await balance.save({ session });
      const [history] = await LeaveAllocation.create([{
        employee: balance.employee,
        leaveType: balance.leaveType,
        year: balance.year,
        amount: adjustment,
        reason: String(reason).trim(),
        source: 'Adjustment',
        performedBy: req.user._id,
        tenantId,
      }], { session });
      await writeLeaveAudit({
        AuditLog, user: req.user, action: 'ADJUST_LEAVE_BALANCE', entity: 'LeaveBalance',
        details: { balance: balance._id, amount: adjustment, reason }, tenantId, session,
      });
      return history;
    });
    const [employee, leaveType] = await Promise.all([
      Employee.findOne({ _id: allocation.employee, tenantId }).select('user'),
      LeaveType.findOne({ _id: allocation.leaveType, tenantId }).select('name'),
    ]);
    await Promise.all([
      notifyEmployee({
        io: req.app.get('io'), employee, tenantId, title: 'Leave balance adjusted',
        message: `Your ${leaveType?.name || 'leave'} balance for ${allocation.year} was adjusted by ${adjustment} day(s).`,
        type: adjustment < 0 ? 'warning' : 'success',
      }),
      notifyTenantAdmins({
        io: req.app.get('io'), tenantId, excludeUserId: req.user._id,
        title: 'Leave balance adjusted', message: `A ${leaveType?.name || 'leave'} balance was adjusted by ${adjustment} day(s).`,
      }),
    ]);
    publishLeaveChange(req.app.get('io'), tenantId);
    res.status(201).json({ success: true, data: allocation });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    throw error;
  }
};

export const allocateYearlyPolicy = async (req, res) => {
  const year = Number(req.body.year);
  if (!assertYear(year)) return badRequest(res, 'A valid allocation year is required');
  const tenantId = tenantIdFor(req);
  try {
    const created = await withLeaveTransaction(async (session) => {
      const employees = await Employee.find({
        tenantId, isDeleted: { $ne: true }, employmentStatus: { $nin: ['Inactive', 'Terminated'] },
      }).session(session).select('_id');
      if (!employees.length || employees.length > 2000) {
        throw Object.assign(new Error('Yearly policy allocation requires between 1 and 2,000 active employees'), { statusCode: 400 });
      }
      const types = await LeaveType.find({ tenantId, isActive: { $ne: false } }).session(session);
      const allocations = [];
      for (const type of types) {
        for (const employee of employees) {
          const exists = await LeaveBalance.exists({ employee: employee._id, leaveType: type._id, year, tenantId }).session(session);
          if (exists) continue;
          const previous = await LeaveBalance.findOne({
            employee: employee._id, leaveType: type._id, year: year - 1, tenantId,
          }).session(session);
          const previousSummary = previous ? balanceSummary(previous) : null;
          const carry = type.carryForward && previousSummary
            ? Math.min(previousSummary.available, Number(type.maxCarryForward) || 0)
            : 0;
          const balance = await getOrCreateBalance({
            employee: employee._id, leaveType: type, year, tenantId, session,
          });
          balance.carriedForward = carry;
          balance.carryForwardExpiresAt = carry > 0
            ? new Date(Date.UTC(year, Number(type.carryForwardExpiryMonths), 1))
            : null;
          await balance.save({ session });
          const [allocation] = await LeaveAllocation.create([{
            employee: employee._id,
            leaveType: type._id,
            year,
            amount: type.duration,
            reason: `Annual policy allocation for ${year}`,
            source: 'Policy',
            performedBy: req.user._id,
            tenantId,
          }], { session });
          allocations.push(allocation);
          if (carry > 0) {
            const [carryRecord] = await LeaveAllocation.create([{
              employee: employee._id,
              leaveType: type._id,
              year,
              amount: carry,
              reason: `Carry-forward from ${year - 1}`,
              source: 'Carry Forward',
              performedBy: req.user._id,
              tenantId,
            }], { session });
            allocations.push(carryRecord);
          }
        }
      }
      await writeLeaveAudit({
        AuditLog, user: req.user, action: 'RUN_YEARLY_LEAVE_POLICY', entity: 'LeaveBalance',
        details: { year, allocationCount: allocations.length, employeeCount: employees.length },
        tenantId, session,
      });
      return allocations;
    });
    const employees = await Employee.find({
      _id: { $in: [...new Set(created.map(({ employee }) => String(employee)))] },
      tenantId,
    }).select('user');
    await Promise.all([
      notifyEmployees({
        io: req.app.get('io'), employees, tenantId, title: 'Annual leave balances allocated',
        message: `Your leave balances for ${year} have been initialized from the annual policy.`,
        type: 'success',
      }),
      notifyTenantAdmins({
        io: req.app.get('io'), tenantId, excludeUserId: req.user._id,
        title: 'Annual leave policy applied',
        message: `The annual leave policy was applied for ${year} to ${employees.length} employee(s).`,
      }),
    ]);
    publishLeaveChange(req.app.get('io'), tenantId);
    res.status(201).json({ success: true, data: { allocated: created.length, year } });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    throw error;
  }
};

export const leaveYear = (req, res) => {
  res.json({ success: true, data: { year: currentLeaveYear() } });
};
