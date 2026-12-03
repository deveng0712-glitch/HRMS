import Attendance from '../models/Attendance.js';
import Employee from '../models/Employee.js';
import LeaveApplication from '../models/LeaveApplication.js';
import { getISTDayRange, parseDateInIST } from '../utils/dateTime.js';
import { notifyEmployee, notifyTenantAdmins } from '../services/notificationService.js';

const getEmployeeForUser = async (user) => Employee.findOne({
  user: user._id,
  tenantId: user.tenantId,
  isDeleted: { $ne: true },
  employmentStatus: { $nin: ['Inactive', 'Terminated'] },
}).select('user fullName employeeCode department designation tenantId employmentStatus isDeleted');

const getCurrentAttendance = async (employee) => {
  const { start, end } = getISTDayRange(new Date());
  return Attendance.findOne({ employee: employee._id, date: { $gte: start, $lt: end } });
};

const getApprovedLeaveToday = async (employee, start, end) => LeaveApplication.findOne({
  employee: employee._id,
  tenantId: employee.tenantId,
  status: 'Approved',
  startDate: { $lt: end },
  endDate: { $gte: start },
}).populate('leaveType', 'name code isPaid');

export const getMyAttendance = async (req, res) => {
  const employee = await getEmployeeForUser(req.user);
  if (!employee) {
    return res.json({ success: true, data: { employee: null, attendance: null, approvedLeave: null } });
  }

  const { start, end } = getISTDayRange(new Date());
  const [attendance, approvedLeave] = await Promise.all([
    getCurrentAttendance(employee),
    getApprovedLeaveToday(employee, start, end),
  ]);
  res.json({ success: true, data: { employee, attendance, approvedLeave } });
};

export const getAttendances = async (req, res) => {
  const canViewAll = ['Super Admin', 'HR Admin', 'HR Executive'].includes(req.user.role);
  const employee = canViewAll ? null : await getEmployeeForUser(req.user);
  const filter = canViewAll
    ? { tenantId: req.user.tenantId || 'default' }
    : { employee: employee?._id || null, tenantId: req.user.tenantId || 'default' };
  if (req.query.date) {
    const { start, end } = getISTDayRange(req.query.date);
    if (Number.isNaN(start.getTime())) {
      return res.status(400).json({ success: false, message: 'A valid attendance date is required' });
    }
    filter.date = { $gte: start, $lt: end };
  }
  const list = await Attendance.find(filter)
    .populate('employee', 'fullName employeeCode department designation')
    .sort({ date: -1 });
  res.json({ success: true, data: list });
};

export const createAttendance = async (req, res) => {
  if (req.user.role === 'Employee') {
    return res.status(403).json({ success: false, message: 'Attendance records are managed by HR.' });
  }
  const tenantId = req.user.tenantId || 'default';
  const employee = await Employee.findOne({
    _id: req.body.employee,
    tenantId,
    isDeleted: { $ne: true },
  }).select('user fullName');
  if (!employee) {
    return res.status(404).json({ success: false, message: 'Employee not found' });
  }
  const { start, end } = getISTDayRange(req.body.date);
  const entry = await Attendance.findOne({
    employee: req.body.employee,
    tenantId,
    date: { $gte: start, $lt: end },
  });
  if (entry) {
    return res.status(400).json({ success: false, message: 'Attendance already exists for this employee and date' });
  }

  const payload = { ...req.body, date: start, tenantId };
  delete payload.employee;
  payload.employee = employee._id;
  delete payload.checkInLocation;
  delete payload.checkOutLocation;
  if (payload.checkIn) payload.checkIn = parseDateInIST(payload.checkIn);
  if (payload.checkOut) payload.checkOut = parseDateInIST(payload.checkOut);

  const record = await Attendance.create(payload);
  await notifyEmployee({
    io: req.app.get('io'), employee, tenantId,
    title: 'Attendance record updated',
    message: `Your attendance record for ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }).format(record.date)} was updated by HR.`,
  });
  res.status(201).json({ success: true, data: record });
};

export const checkIn = async (req, res) => {
  const employee = await getEmployeeForUser(req.user);
  if (!employee) {
    return res.status(404).json({ success: false, message: 'No employee profile matches your account email' });
  }

  const { start, end } = getISTDayRange(new Date());
  const approvedLeave = await getApprovedLeaveToday(employee, start, end);
  if (approvedLeave) {
    return res.status(403).json({ success: false, message: 'You are on approved leave today.' });
  }

  let record = await Attendance.findOne({ employee: employee._id, date: { $gte: start, $lt: end } });

  if (!record) {
    record = new Attendance({ employee: employee._id, date: start, status: 'Present' });
  } else if (record.checkIn) {
    return res.status(400).json({ success: false, message: 'You have already checked in today' });
  }

  record.checkIn = new Date();
  if (!record.status || record.status === 'Absent') record.status = 'Present';
  await record.save();

  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: employee.tenantId, excludeUserId: req.user._id,
    title: 'Employee checked in',
    message: `${employee.fullName} checked in for work.`,
  });
  res.json({ success: true, data: record });
};

export const checkOut = async (req, res) => {
  const employee = await getEmployeeForUser(req.user);
  if (!employee) {
    return res.status(404).json({ success: false, message: 'No employee profile matches your account email' });
  }

  const { start, end } = getISTDayRange(new Date());
  const approvedLeave = await getApprovedLeaveToday(employee, start, end);
  if (approvedLeave) {
    return res.status(403).json({ success: false, message: 'You are on approved leave today.' });
  }

  const record = await Attendance.findOne({ employee: employee._id, date: { $gte: start, $lt: end } });
  if (!record) {
    return res.status(404).json({ success: false, message: 'Check in before checking out' });
  }
  if (!record.checkIn) {
    return res.status(400).json({ success: false, message: 'Check in before checking out' });
  }
  if (record.checkOut) {
    return res.status(400).json({ success: false, message: 'You have already checked out today' });
  }

  record.checkOut = new Date();
  if (record.checkIn && record.checkOut) {
    const elapsedMilliseconds = record.checkOut - record.checkIn;
    const diff = elapsedMilliseconds / (1000 * 60 * 60);
    record.workingHours = Number(diff.toFixed(2));
    if (elapsedMilliseconds < 8 * 60 * 60 * 1000) record.status = 'Absent';
  }
  await record.save();

  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: employee.tenantId, excludeUserId: req.user._id,
    title: 'Employee checked out',
    message: `${employee.fullName} checked out for the day.`,
  });
  res.json({ success: true, data: record });
};
