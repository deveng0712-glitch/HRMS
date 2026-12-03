import mongoose from 'mongoose';
import Attendance from '../models/Attendance.js';
import AttendanceRegularization from '../models/AttendanceRegularization.js';
import Employee from '../models/Employee.js';
import LeaveApplication from '../models/LeaveApplication.js';
import { getISTDayRange } from '../utils/dateTime.js';
import { recalculateOpenPayrolls } from '../services/payrollCalculation.js';
import { notifyEmployee, notifyTenantAdmins } from '../services/notificationService.js';

const REQUESTED_STATUSES = ['Full Day Present', 'First Half Present', 'Second Half Present'];
const REVIEW_STATUSES = ['Approved', 'Rejected'];

const requestError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export const createAttendanceRegularization = async (req, res) => {
  const { date: dateValue, requestedStatus, reason: reasonValue } = req.body;
  const reason = typeof reasonValue === 'string' ? reasonValue.trim() : '';
  if (
    typeof dateValue !== 'string'
    || !/^\d{4}-\d{2}-\d{2}$/.test(dateValue)
    || !REQUESTED_STATUSES.includes(requestedStatus)
    || !reason
    || reason.length > 1000
  ) {
    return res.status(400).json({
      success: false,
      message: 'A valid attendance date, regularization option, and reason of at most 1000 characters are required',
    });
  }

  const { start, end } = getISTDayRange(dateValue);
  if (Number.isNaN(start.getTime())) {
    return res.status(400).json({ success: false, message: 'A valid attendance date is required' });
  }
  const today = getISTDayRange(new Date()).start;
  const joiningDate = getISTDayRange(req.employee.joiningDate).start;
  if (start > today || start < joiningDate) {
    return res.status(400).json({ success: false, message: 'Regularization must be for a date between your joining date and today' });
  }

  const tenantId = req.employee.tenantId || 'default';
  const [attendance, approvedLeave, existingRequest] = await Promise.all([
    Attendance.findOne({ employee: req.employee._id, tenantId, date: { $gte: start, $lt: end } }),
    LeaveApplication.exists({
      employee: req.employee._id,
      tenantId,
      status: 'Approved',
      startDate: { $lt: end },
      endDate: { $gte: start },
    }),
    AttendanceRegularization.findOne({
      employee: req.employee._id,
      tenantId,
      date: start,
      status: { $in: ['Pending', 'Approved'] },
    }),
  ]);
  if (approvedLeave) {
    return res.status(409).json({ success: false, message: 'Attendance cannot be regularized on an approved leave day' });
  }
  if (attendance && !['Absent', 'Half-day'].includes(attendance.status)) {
    return res.status(409).json({ success: false, message: 'Only absent or half-day attendance can be regularized' });
  }
  if (start.getTime() === today.getTime() && (!attendance || !attendance.checkOut)) {
    return res.status(409).json({ success: false, message: 'Check out before requesting regularization for today' });
  }
  if (existingRequest) {
    return res.status(409).json({ success: false, message: 'A pending or approved request already exists for this date' });
  }

  try {
    const regularization = await AttendanceRegularization.create({
      employee: req.employee._id,
      attendance: attendance?._id || null,
      date: start,
      requestedStatus,
      reason,
      tenantId,
    });
    await notifyTenantAdmins({
      io: req.app.get('io'), tenantId, excludeUserId: req.user._id,
      title: 'Attendance regularization requested',
      message: `${req.employee.fullName} requested an attendance correction for ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }).format(start)}.`,
    });
    res.status(201).json({ success: true, data: regularization });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: 'A pending request already exists for this date' });
    }
    throw error;
  }
};

export const getAttendanceRegularizations = async (req, res) => {
  const filter = { tenantId: req.user.tenantId || 'default' };
  if (req.query.status && ['Pending', 'Approved', 'Rejected'].includes(req.query.status)) {
    filter.status = req.query.status;
  }
  const requests = await AttendanceRegularization.find(filter)
    .populate('employee', 'fullName employeeCode department')
    .populate('reviewer', 'name')
    .sort({ date: -1, createdAt: -1 })
    .limit(200);
  res.json({ success: true, data: requests });
};

export const updateAttendanceRegularization = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'A valid regularization request ID is required' });
  }
  const { status, remarks: remarksValue = '' } = req.body;
  const remarks = typeof remarksValue === 'string' ? remarksValue.trim() : '';
  if (!REVIEW_STATUSES.includes(status) || remarks.length > 1000) {
    return res.status(400).json({ success: false, message: 'Choose Approved or Rejected and provide remarks of at most 1000 characters' });
  }

  const tenantId = req.user.tenantId || 'default';
  const session = await mongoose.startSession();
  let updatedRequest;
  try {
    await session.withTransaction(async () => {
      const request = await AttendanceRegularization.findOne({ _id: req.params.id, tenantId }).session(session);
      if (!request) throw requestError(404, 'Regularization request not found');
      if (request.status !== 'Pending') {
        throw requestError(409, `This regularization request is already ${request.status.toLowerCase()}`);
      }

      if (status === 'Approved') {
        const { start, end } = getISTDayRange(request.date);
        let attendance = await Attendance.findOne({
          employee: request.employee,
          tenantId,
          date: { $gte: start, $lt: end },
        }).session(session);
        if (attendance && !['Absent', 'Half-day'].includes(attendance.status)) {
          throw requestError(409, 'Attendance changed after this request was submitted');
        }
        if (!attendance) {
          attendance = new Attendance({
            employee: request.employee,
            tenantId,
            date: start,
            status: 'Absent',
          });
        }
        attendance.status = request.requestedStatus === 'Full Day Present' ? 'Present' : 'Half-day';
        attendance.regularizationRequest = request._id;
        await attendance.save({ session });
        request.attendance = attendance._id;

        const employee = await Employee.findOne({ _id: request.employee, tenantId }).session(session);
        if (!employee) throw requestError(404, 'Employee not found');
        await recalculateOpenPayrolls({ employee, date: request.date, session });
      }

      request.status = status;
      request.reviewer = req.user._id;
      const reviewedAt = new Date();
      request.reviewedAt = reviewedAt;
      request.statusUpdatedAt = reviewedAt;
      if (status === 'Approved') request.approvedAt = reviewedAt;
      if (status === 'Rejected') request.rejectedAt = reviewedAt;
      request.reviewRemarks = remarks;
      await request.save({ session });
      updatedRequest = request;
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    throw error;
  } finally {
    await session.endSession();
  }

  await updatedRequest.populate([
    { path: 'employee', select: 'fullName employeeCode user' },
    { path: 'reviewer', select: 'name' },
  ]);
  await notifyEmployee({
    io: req.app.get('io'), employee: updatedRequest.employee, tenantId,
    title: `Attendance correction ${status.toLowerCase()}`,
    message: `Your attendance correction request was ${status.toLowerCase()}${remarks ? `: ${remarks}` : '.'}`,
    type: status === 'Approved' ? 'success' : 'warning',
  });
  res.json({ success: true, data: updatedRequest });
};
