import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { io as createSocketClient } from 'socket.io-client';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { server } from '../server.js';
import Attendance from '../models/Attendance.js';
import Department from '../models/Department.js';
import Employee from '../models/Employee.js';
import LeaveApplication from '../models/LeaveApplication.js';
import LeaveAllocation from '../models/LeaveAllocation.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveType from '../models/LeaveType.js';
import Notification from '../models/Notification.js';
import Payroll from '../models/Payroll.js';
import RefreshTokenSession from '../models/RefreshTokenSession.js';
import User from '../models/User.js';
import { getISTDayRange } from '../utils/dateTime.js';
import { generateAccessToken, generateRefreshToken } from '../utils/generateToken.js';

process.env.JWT_SECRET = 'employee-portal-test-secret';
const currentYear = Number(new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
}).format(new Date()));

let memoryServer;
let baseUrl;
let departmentId;
let designationId;
let employeeOne;
let employeeTwo;
let userOne;
let userTwo;
let leaveType;
let ownPendingLeave;
let otherPendingLeave;
let ownPaidPayroll;
let otherPaidPayroll;
let admin;
let submittedApplicationId;

const employeeData = (user, employeeCode, fullName) => ({
  user: user._id,
  employeeCode,
  fullName,
  email: user.email,
  phone: employeeCode === 'EMP-TEST-1'
    ? '9000000001'
    : employeeCode === 'EMP-TEST-2'
      ? '9000000002'
      : '9000000003',
  department: departmentId,
  designation: designationId,
  joiningDate: new Date('2024-01-01T00:00:00.000Z'),
  employmentStatus: 'Active',
  tenantId: 'default',
});

const authHeaders = (user) => ({
  Authorization: `Bearer ${generateAccessToken(user)}`,
  'Content-Type': 'application/json',
});

const request = (path, user, options = {}) => fetch(`${baseUrl}${path}`, {
  ...options,
  headers: { ...authHeaders(user), ...(options.headers || {}) },
});

before(async () => {
  memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(memoryServer.getUri());

  departmentId = new mongoose.Types.ObjectId();
  designationId = new mongoose.Types.ObjectId();
  await Department.create({
    _id: departmentId,
    name: 'Leave Test Department',
    code: 'LTD',
    tenantId: 'default',
  });

  userOne = await User.create({
    name: 'Employee One',
    email: 'employee-one@example.test',
    password: 'Employee@123',
    role: 'Employee',
  });
  userTwo = await User.create({
    name: 'Employee Two',
    email: 'employee-two@example.test',
    password: 'Employee@123',
    role: 'Employee',
  });
  employeeOne = await Employee.create(employeeData(userOne, 'EMP-TEST-1', 'Employee One'));
  employeeTwo = await Employee.create(employeeData(userTwo, 'EMP-TEST-2', 'Employee Two'));

  leaveType = await LeaveType.create({
    name: 'Annual Leave',
    code: 'AL',
    duration: 10,
    tenantId: 'default',
  });
  ownPendingLeave = await LeaveApplication.create({
    employee: employeeOne._id,
    leaveType: leaveType._id,
    startDate: new Date(`${currentYear}-03-02T00:00:00.000Z`),
    endDate: new Date(`${currentYear}-03-02T00:00:00.000Z`),
    days: 1,
    reason: 'Personal appointment',
    status: 'Pending',
  });
  otherPendingLeave = await LeaveApplication.create({
    employee: employeeTwo._id,
    leaveType: leaveType._id,
    startDate: new Date(`${currentYear}-03-03T00:00:00.000Z`),
    endDate: new Date(`${currentYear}-03-03T00:00:00.000Z`),
    days: 1,
    reason: 'Personal appointment',
    status: 'Pending',
  });
  await LeaveApplication.create({
    employee: employeeOne._id,
    leaveType: leaveType._id,
    startDate: new Date(`${currentYear}-03-15T00:00:00.000Z`),
    endDate: new Date(`${currentYear}-03-16T00:00:00.000Z`),
    days: 2,
    reason: 'Approved annual leave',
    status: 'Approved',
  });
  await Attendance.create({
    employee: employeeOne._id,
    date: getISTDayRange(new Date()).start,
    status: 'Present',
  });
  await Attendance.create({
    employee: employeeTwo._id,
    date: getISTDayRange(new Date()).start,
    status: 'Present',
  });
  ownPaidPayroll = await Payroll.create({
    employee: employeeOne._id,
    month: 'March',
    year: currentYear,
    basicSalary: 50000,
    status: 'Paid',
    paymentDate: new Date(`${currentYear}-04-01T00:00:00.000Z`),
  });
  otherPaidPayroll = await Payroll.create({
    employee: employeeTwo._id,
    month: 'March',
    year: currentYear,
    basicSalary: 60000,
    status: 'Paid',
    paymentDate: new Date(`${currentYear}-04-01T00:00:00.000Z`),
  });
  admin = await User.create({
    name: 'Portal Test Admin',
    email: 'portal-admin@example.test',
    password: 'Admin@123',
    role: 'Super Admin',
    permissions: ['view', 'add', 'edit', 'delete', 'approve'],
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});

test('employee portal returns only the authenticated employee data', async () => {
  const response = await request('/employee-portal', userOne);
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(String(data.employee._id), String(employeeOne._id));
  assert.deepEqual(data.attendance.map((item) => String(item.employee)), [String(employeeOne._id)]);
  assert.ok(data.leaveApplications.every((item) => String(item.employee) === String(employeeOne._id)));
  assert.deepEqual(data.payroll.map((item) => String(item.employee)), [String(employeeOne._id)]);
  assert.equal(data.leaveBalances[0].entitlement, 10);
  assert.equal(data.leaveBalances[0].used, 2);
  assert.equal(data.leaveBalances[0].remaining, 8);
});

test('refresh tokens require an active, unexpired session', async () => {
  const refreshToken = generateRefreshToken(userOne);
  const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
  userOne.refreshToken = refreshToken;
  await userOne.save();
  const session = await RefreshTokenSession.create({
    user: userOne._id,
    tokenHash,
    expiresAt: new Date(Date.now() + 60_000),
  });

  try {
    const validResponse = await request('/auth/refresh', userOne, {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
    assert.equal(validResponse.status, 200);

    session.expiresAt = new Date(Date.now() - 1_000);
    await session.save();
    const expiredResponse = await request('/auth/refresh', userOne, {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
    assert.equal(expiredResponse.status, 401);
  } finally {
    userOne.refreshToken = '';
    await userOne.save();
    await RefreshTokenSession.deleteMany({ user: userOne._id });
  }
});

test('notifications are user-scoped and can be marked as read by their owner', async () => {
  const [ownNotification, otherNotification] = await Notification.create([
    { user: userOne._id, title: 'Own notification', message: 'For employee one' },
    { user: userTwo._id, title: 'Other notification', message: 'For employee two' },
  ]);

  try {
    const listResponse = await request('/notifications', userOne);
    assert.equal(listResponse.status, 200);
    const notificationList = (await listResponse.json()).data;
    assert.ok(notificationList.some((item) => item._id === String(ownNotification._id)));
    assert.ok(notificationList.every((item) => item._id !== String(otherNotification._id)));

    const markResponse = await request(`/notifications/${ownNotification._id}/read`, userOne, {
      method: 'PUT',
      body: JSON.stringify({}),
    });
    assert.equal(markResponse.status, 200);
    assert.equal((await markResponse.json()).data.isRead, true);

    const otherMarkResponse = await request(`/notifications/${otherNotification._id}/read`, userOne, {
      method: 'PUT',
      body: JSON.stringify({}),
    });
    assert.equal(otherMarkResponse.status, 404);
    assert.equal((await Notification.findById(otherNotification._id)).isRead, false);
  } finally {
    await Notification.deleteMany({ _id: { $in: [ownNotification._id, otherNotification._id] } });
  }
});

test('employee check-in and check-out require and persist valid locations', async () => {
  const missingLocation = await request('/attendance/check-in', userOne, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  assert.equal(missingLocation.status, 400);

  const invalidLocation = await request('/attendance/check-in', userOne, {
    method: 'POST',
    body: JSON.stringify({ location: { latitude: 95, longitude: 77.5947 } }),
  });
  assert.equal(invalidLocation.status, 400);

  userOne.permissionsConfigured = true;
  userOne.permissions = [];
  await userOne.save();
  try {
    const deniedLocation = await request('/attendance/check-in', userOne, {
      method: 'POST',
      body: JSON.stringify({ location: { latitude: 12.9717, longitude: 77.5947 } }),
    });
    assert.equal(deniedLocation.status, 403);
  } finally {
    userOne.permissionsConfigured = false;
    userOne.permissions = [];
    await userOne.save();
  }

  const checkInResponse = await request('/attendance/check-in', userOne, {
    method: 'POST',
    body: JSON.stringify({
      location: {
        latitude: 12.9717,
        longitude: 77.5947,
        accuracy: 18,
        area: 'MG Road',
        district: 'Bengaluru Urban',
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        pinCode: '560001',
        addressUnavailable: false,
        capturedAt: new Date().toISOString(),
      },
    }),
  });
  assert.equal(checkInResponse.status, 200);
  const checkedIn = (await checkInResponse.json()).data;
  assert.equal(String(checkedIn.employee), String(employeeOne._id));
  assert.ok(checkedIn.checkIn);
  assert.equal(checkedIn.checkInLocation.latitude, 12.9717);
  assert.equal(checkedIn.checkInLocation.area, 'MG Road');
  assert.equal(checkedIn.checkInLocation.district, 'Bengaluru Urban');

  const duplicateCheckIn = await request('/attendance/check-in', userOne, {
    method: 'POST',
    body: JSON.stringify({ location: { latitude: 12.9717, longitude: 77.5947 } }),
  });
  assert.equal(duplicateCheckIn.status, 400);

  const checkOutResponse = await request('/attendance/check-out', userOne, {
    method: 'POST',
    body: JSON.stringify({
      location: {
        latitude: 12.9720,
        longitude: 77.5950,
        accuracy: 22,
        area: 'Cubbon Park',
        district: 'Bengaluru Urban',
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        pinCode: '560001',
        addressUnavailable: false,
        capturedAt: new Date().toISOString(),
      },
    }),
  });
  assert.equal(checkOutResponse.status, 200);
  const checkedOut = (await checkOutResponse.json()).data;
  assert.ok(checkedOut.checkOut);
  assert.equal(checkedOut.checkOutLocation.latitude, 12.9720);
  assert.equal(checkedOut.checkOutLocation.area, 'Cubbon Park');
  assert.ok(checkedOut.workingHours >= 0);
  assert.equal(checkedOut.status, 'Absent');
  const storedAttendance = await Attendance.collection.findOne({
    _id: new mongoose.Types.ObjectId(checkedOut._id),
  });
  assert.equal(storedAttendance.checkInLocation.latitude, 12.9717);
  assert.equal(storedAttendance.checkOutLocation.latitude, 12.9720);
  assert.equal(storedAttendance.checkOutLocation.pinCode, '560001');

  const duplicateCheckOut = await request('/attendance/check-out', userOne, {
    method: 'POST',
    body: JSON.stringify({ location: { latitude: 12.9720, longitude: 77.5950 } }),
  });
  assert.equal(duplicateCheckOut.status, 400);

  const secondEmployeeCheckIn = await request('/attendance/check-in', userTwo, {
    method: 'POST',
    body: JSON.stringify({ location: { latitude: 12.9715, longitude: 77.5945 } }),
  });
  assert.equal(secondEmployeeCheckIn.status, 200);
  assert.equal((await secondEmployeeCheckIn.json()).data.checkInLocation.latitude, 12.9715);

  const employeePortalResponse = await request('/employee-portal', userOne);
  const employeePortal = (await employeePortalResponse.json()).data;
  const employeeAttendance = employeePortal.attendance.find((record) => (
    String(record.employee) === String(employeeOne._id) && record.checkIn
  ));
  assert.equal(employeeAttendance.checkInLocation.latitude, 12.9717);
  assert.equal(employeeAttendance.checkOutLocation.latitude, 12.9720);

  const adminAttendanceResponse = await request('/attendance', admin);
  const adminAttendance = (await adminAttendanceResponse.json()).data
    .find((record) => String(record.employee._id) === String(employeeOne._id) && record.checkIn);
  assert.equal(adminAttendance.checkInLocation.latitude, 12.9717);
  assert.equal(adminAttendance.checkOutLocation.latitude, 12.9720);

  employeeTwo.employmentStatus = 'Inactive';
  await employeeTwo.save();
  try {
    const inactiveCheckIn = await request('/attendance/check-in', userTwo, {
      method: 'POST',
      body: JSON.stringify({ location: { latitude: 12.9715, longitude: 77.5945 } }),
    });
    assert.equal(inactiveCheckIn.status, 404);
  } finally {
    employeeTwo.employmentStatus = 'Active';
    await employeeTwo.save();
  }
});

test('approved leave blocks employee check-in and check-out for the day', async () => {
  const { start } = getISTDayRange(new Date());
  const application = await LeaveApplication.create({
    employee: employeeOne._id,
    leaveType: leaveType._id,
    startDate: start,
    endDate: start,
    days: 1,
    reason: 'Approved leave attendance guard',
    status: 'Approved',
    tenantId: employeeOne.tenantId,
  });

  try {
    const attendanceResponse = await request('/attendance/mine', userOne);
    const attendanceData = await attendanceResponse.json();
    assert.equal(attendanceResponse.status, 200);
    assert.equal(String(attendanceData.data.approvedLeave._id), String(application._id));

    for (const action of ['check-in', 'check-out']) {
      const response = await request(`/attendance/${action}`, userOne, {
        method: 'POST',
        body: JSON.stringify({ location: { latitude: 12.9716, longitude: 77.5946 } }),
      });
      assert.equal(response.status, 403);
      assert.equal((await response.json()).message, 'You are on approved leave today.');
    }
  } finally {
    await application.deleteOne();
  }
});

test('employee regularization approval updates attendance and open payroll; rejection leaves attendance unchanged', async () => {
  const offsetMs = 330 * 60 * 1000;
  const workdays = [];
  for (let daysAgo = 1; daysAgo <= 14 && workdays.length < 2; daysAgo += 1) {
    const dayStart = getISTDayRange(new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000)).start;
    const weekday = new Date(dayStart.getTime() + offsetMs).getUTCDay();
    if (weekday >= 1 && weekday <= 5) {
      workdays.push(new Date(dayStart.getTime() + offsetMs).toISOString().slice(0, 10));
    }
  }
  assert.equal(workdays.length, 2);

  const [year, monthNumber] = workdays[0].split('-').map(Number);
  const month = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ][monthNumber - 1];
  const payrollResponse = await request('/payroll/generate', admin, {
    method: 'POST',
    body: JSON.stringify({
      employeeId: String(employeeTwo._id),
      month,
      year,
      basicSalary: 30000,
    }),
  });
  assert.equal(payrollResponse.status, 201);
  const payroll = (await payrollResponse.json()).data;
  const before = payroll.attendanceSummary;

  const submissionResponse = await request('/employee-portal/attendance/regularizations', userTwo, {
    method: 'POST',
    body: JSON.stringify({
      date: workdays[0],
      requestedStatus: 'First Half Present',
      reason: 'Forgot to check in before starting work',
    }),
  });
  assert.equal(submissionResponse.status, 201);
  const submission = (await submissionResponse.json()).data;

  const employeePortalResponse = await request('/employee-portal', userTwo);
  const employeePortal = (await employeePortalResponse.json()).data;
  assert.ok(employeePortal.attendanceRegularizations.some((request) => String(request._id) === String(submission._id)));

  const adminRequestsResponse = await request('/attendance/regularizations?status=Pending', admin);
  assert.equal(adminRequestsResponse.status, 200);
  assert.ok((await adminRequestsResponse.json()).data.some((request) => String(request._id) === String(submission._id)));

  const approvalResponse = await request(`/attendance/regularizations/${submission._id}/status`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Approved', remarks: 'Approved after review' }),
  });
  assert.equal(approvalResponse.status, 200);
  const approvedRegularization = (await approvalResponse.json()).data;
  assert.equal(approvedRegularization.status, 'Approved');
  assert.ok(approvedRegularization.submittedAtIST);
  assert.ok(approvedRegularization.approvedAtIST);
  assert.ok(approvedRegularization.statusUpdatedAtIST);

  const { start, end } = getISTDayRange(workdays[0]);
  const regularizedAttendance = await Attendance.findOne({
    employee: employeeTwo._id,
    date: { $gte: start, $lt: end },
  });
  assert.equal(regularizedAttendance.status, 'Half-day');
  assert.equal(String(regularizedAttendance.regularizationRequest), String(submission._id));

  const updatedPayroll = await Payroll.findById(payroll._id);
  assert.equal(updatedPayroll.attendanceSummary.presentDays, before.presentDays + 0.5);
  assert.equal(updatedPayroll.attendanceSummary.absentDays, before.absentDays - 0.5);
  assert.equal(
    updatedPayroll.basicSalary,
    Number((updatedPayroll.salaryBasis.basicSalary * updatedPayroll.attendanceSummary.adjustmentFactor).toFixed(2))
  );

  const rejectedSubmissionResponse = await request('/employee-portal/attendance/regularizations', userTwo, {
    method: 'POST',
    body: JSON.stringify({
      date: workdays[1],
      requestedStatus: 'Full Day Present',
      reason: 'Requesting review of the missed attendance entry',
    }),
  });
  assert.equal(rejectedSubmissionResponse.status, 201);
  const rejectedSubmission = (await rejectedSubmissionResponse.json()).data;
  const rejectionResponse = await request(`/attendance/regularizations/${rejectedSubmission._id}/status`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Rejected', remarks: 'Insufficient details' }),
  });
  assert.equal(rejectionResponse.status, 200);
  const rejectedRegularization = (await rejectionResponse.json()).data;
  assert.equal(rejectedRegularization.status, 'Rejected');
  assert.ok(rejectedRegularization.rejectedAtIST);
  const rejectedDate = getISTDayRange(workdays[1]);
  assert.equal(await Attendance.findOne({
    employee: employeeTwo._id,
    date: { $gte: rejectedDate.start, $lt: rejectedDate.end },
  }), null);
});

test('employee can apply for leave and cannot cancel another employee leave', async () => {
  const applyResponse = await request('/employee-portal/leaves', userOne, {
    method: 'POST',
    body: JSON.stringify({
      leaveType: String(leaveType._id),
      startDate: `${currentYear}-03-10`,
      endDate: `${currentYear}-03-11`,
      reason: 'Family event',
      employee: String(employeeTwo._id),
      status: 'Approved',
      days: 99,
    }),
  });
  assert.equal(applyResponse.status, 201);
  const applied = await applyResponse.json();
  submittedApplicationId = applied.data._id;
  assert.equal(String(applied.data.employee), String(employeeOne._id));
  assert.equal(applied.data.status, 'Pending');
  assert.equal(applied.data.days, 2);
  assert.ok(await Notification.findOne({ user: admin._id, title: 'Leave request submitted' }));

  const overlappingResponse = await request('/employee-portal/leaves', userOne, {
    method: 'POST',
    body: JSON.stringify({
      leaveType: String(leaveType._id),
      startDate: `${currentYear}-03-10`,
      endDate: `${currentYear}-03-11`,
      reason: 'Duplicate date range',
    }),
  });
  assert.equal(overlappingResponse.status, 409);

  const overBalanceResponse = await request('/employee-portal/leaves', userOne, {
    method: 'POST',
    body: JSON.stringify({
      leaveType: String(leaveType._id),
      startDate: `${currentYear}-04-10`,
      endDate: `${currentYear}-04-18`,
      reason: 'Long leave',
    }),
  });

  assert.equal(overBalanceResponse.status, 400);

  const otherCancelResponse = await request(
    `/employee-portal/leaves/${otherPendingLeave._id}/cancel`,
    userOne,
    { method: 'PATCH' }
  );
  assert.equal(otherCancelResponse.status, 404);

  const cancelResponse = await request(
    `/employee-portal/leaves/${ownPendingLeave._id}/cancel`,
    userOne,
    { method: 'PATCH' }
  );
  assert.equal(cancelResponse.status, 200);
  assert.equal((await cancelResponse.json()).data.status, 'Cancelled');

  const halfDayResponse = await request('/employee-portal/leaves', userOne, {
    method: 'POST',
    body: JSON.stringify({
      leaveType: String(leaveType._id),
      startDate: `${currentYear}-03-20`,
      endDate: `${currentYear}-03-20`,
      leaveUnit: 'Half Day',
      halfDayPeriod: 'Morning',
      reason: 'Half-day appointment',
    }),
  });
  assert.equal(halfDayResponse.status, 201);
  const halfDayApplication = (await halfDayResponse.json()).data;
  assert.equal(halfDayApplication.days, 0.5);
  assert.equal(halfDayApplication.leaveUnit, 'Half Day');
  const halfDayCancelResponse = await request(
    `/employee-portal/leaves/${halfDayApplication._id}/cancel`,
    userOne,
    { method: 'PATCH' }
  );
  assert.equal(halfDayCancelResponse.status, 200);
});

test('admin approval deducts once, cancellation restores, and batch allocations are idempotent', async () => {
  const approval = await request(`/leaves/applications/${submittedApplicationId}/status`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Approved', remarks: 'Approved for testing' }),
  });
  assert.equal(approval.status, 200);
  const approved = await approval.json();
  assert.equal(approved.data.status, 'Approved');
  assert.ok(approved.data.submittedAtIST);
  assert.ok(approved.data.approvedAtIST);
  assert.ok(approved.data.statusUpdatedAtIST);
  assert.ok(await Notification.findOne({ user: userOne._id, title: 'Leave request approved' }));

  const duplicateApproval = await request(`/leaves/applications/${submittedApplicationId}/status`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Approved', remarks: 'Repeated approval' }),
  });
  assert.equal(duplicateApproval.status, 409);

  const approvedBalance = await LeaveBalance.findOne({ employee: employeeOne._id, leaveType: leaveType._id, year: currentYear });
  assert.equal(approvedBalance.used, 4);
  assert.equal(approvedBalance.pending, 0);

  const cancellation = await request(`/leaves/applications/${submittedApplicationId}/status`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Cancelled', remarks: 'Schedule changed' }),
  });
  assert.equal(cancellation.status, 200);
  assert.ok((await cancellation.json()).data.statusUpdatedAtIST);
  const restoredBalance = await LeaveBalance.findOne({ employee: employeeOne._id, leaveType: leaveType._id, year: currentYear });
  assert.equal(restoredBalance.used, 2);

  const allocationRequest = {
    leaveType: String(leaveType._id),
    year: currentYear,
    amount: 2,
    employeeIds: [String(employeeTwo._id)],
    batchKey: 'test-batch-employee-two',
    reason: 'Annual grant',
  };
  const allocation = await request('/leaves/allocations', admin, {
    method: 'POST',
    body: JSON.stringify(allocationRequest),
  });
  assert.equal(allocation.status, 201);
  const createdAllocations = (await allocation.json()).data;
  assert.equal(createdAllocations.length, 1);
  assert.ok(await Notification.findOne({ user: userTwo._id, title: 'Leave balance allocated' }));
  const repeatedAllocation = await request('/leaves/allocations', admin, {
    method: 'POST',
    body: JSON.stringify(allocationRequest),
  });
  assert.equal(repeatedAllocation.status, 409);
  const allocatedBalance = await LeaveBalance.findOne({ employee: employeeTwo._id, leaveType: leaveType._id, year: currentYear });
  assert.equal(allocatedBalance.allocated, 2);
  assert.equal(await LeaveAllocation.countDocuments({ batchKey: allocationRequest.batchKey }), 1);

  const bulkTypeResponse = await request('/leaves/types', admin, {
    method: 'POST',
    body: JSON.stringify({ name: 'Bulk Test Leave', code: 'BTL', duration: 0 }),
  });
  assert.equal(bulkTypeResponse.status, 201);
  const bulkType = (await bulkTypeResponse.json()).data;
  const bulkRequest = {
    leaveType: bulkType._id,
    year: currentYear,
    amount: 1.5,
    departmentIds: [String(departmentId)],
    batchKey: 'test-batch-department',
    reason: 'Department allocation',
  };
  const bulkResponse = await request('/leaves/allocations', admin, {
    method: 'POST',
    body: JSON.stringify(bulkRequest),
  });
  assert.equal(bulkResponse.status, 201);
  assert.equal((await bulkResponse.json()).data.length, 2);
  assert.equal(await LeaveBalance.countDocuments({ leaveType: bulkType._id, year: currentYear, allocated: 1.5 }), 2);
  const repeatedBulkResponse = await request('/leaves/allocations', admin, {
    method: 'POST',
    body: JSON.stringify(bulkRequest),
  });
  assert.equal(repeatedBulkResponse.status, 409);
});

test('leave options, type CRUD, policy carry-forward, balance adjustments, and history endpoints work', async () => {
  const optionsResponse = await request('/leaves/options', admin);
  assert.equal(optionsResponse.status, 200);
  const options = (await optionsResponse.json()).data;
  assert.ok(options.employees.every((employee) => !Object.hasOwn(employee, 'email')));

  const viewOnlyUser = await User.create({
    name: 'Leave Read Only',
    email: 'leave-readonly@example.test',
    password: 'Reader@123',
    role: 'HR Executive',
    permissions: ['leaves:view'],
  });
  const viewOnlyTypes = await request('/leaves/types', viewOnlyUser);
  assert.equal(viewOnlyTypes.status, 200);
  const deniedTypeCreate = await request('/leaves/types', viewOnlyUser, {
    method: 'POST',
    body: JSON.stringify({ name: 'Not Allowed', code: 'NA', duration: 1 }),
  });
  assert.equal(deniedTypeCreate.status, 403);

  const typesResponse = await request('/leaves/types', admin);
  assert.equal(typesResponse.status, 200);
  assert.ok((await typesResponse.json()).data.some((type) => type._id === String(leaveType._id)));

  const disposableTypeResponse = await request('/leaves/types', admin, {
    method: 'POST',
    body: JSON.stringify({ name: 'Temporary Leave', code: 'TMP', duration: 2 }),
  });
  assert.equal(disposableTypeResponse.status, 201);
  const disposableType = (await disposableTypeResponse.json()).data;
  const updateDisposableResponse = await request(`/leaves/types/${disposableType._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ name: 'Temporary Leave Updated', duration: 3 }),
  });
  assert.equal(updateDisposableResponse.status, 200);
  assert.equal((await updateDisposableResponse.json()).data.duration, 3);
  const deleteDisposableResponse = await request(`/leaves/types/${disposableType._id}`, admin, { method: 'DELETE' });
  assert.equal(deleteDisposableResponse.status, 200);

  const carryTypeResponse = await request('/leaves/types', admin, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Carry Policy Leave',
      code: 'CPL',
      duration: 4,
      carryForward: true,
      maxCarryForward: 2,
      carryForwardExpiryMonths: 12,
    }),
  });
  assert.equal(carryTypeResponse.status, 201);
  const carryType = (await carryTypeResponse.json()).data;
  await LeaveBalance.create({
    employee: employeeOne._id,
    leaveType: carryType._id,
    year: currentYear - 1,
    allocated: 4,
    used: 1,
    tenantId: employeeOne.tenantId,
  });

  const policyResponse = await request('/leaves/policies/allocate-year', admin, {
    method: 'POST',
    body: JSON.stringify({ year: currentYear }),
  });
  assert.equal(policyResponse.status, 201);
  const policyBalance = await LeaveBalance.findOne({
    employee: employeeOne._id, leaveType: carryType._id, year: currentYear,
  });
  assert.equal(policyBalance.allocated, 4);
  assert.equal(policyBalance.carriedForward, 2);
  assert.ok(policyBalance.carryForwardExpiresAt);

  const repeatedPolicyResponse = await request('/leaves/policies/allocate-year', admin, {
    method: 'POST',
    body: JSON.stringify({ year: currentYear }),
  });
  assert.equal((await repeatedPolicyResponse.json()).data.allocated, 0);

  const adminApplicationResponse = await request('/leaves/applications', admin, {
    method: 'POST',
    body: JSON.stringify({
      employee: String(employeeTwo._id),
      leaveType: String(leaveType._id),
      startDate: `${currentYear}-03-25`,
      endDate: `${currentYear}-03-25`,
      reason: 'Admin-entered request',
    }),
  });
  assert.equal(adminApplicationResponse.status, 201);
  const adminApplication = (await adminApplicationResponse.json()).data;
  const rejectAdminApplication = await request(`/leaves/applications/${adminApplication._id}/status`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Rejected', remarks: 'Not approved' }),
  });
  assert.equal(rejectAdminApplication.status, 200);

  const blockedDeleteResponse = await request(`/leaves/types/${carryType._id}`, admin, { method: 'DELETE' });
  assert.equal(blockedDeleteResponse.status, 409);

  const balanceResponse = await request(`/leaves/balances?year=${currentYear}&employeeId=${employeeOne._id}`, admin);
  assert.equal(balanceResponse.status, 200);
  const balanceRows = (await balanceResponse.json()).data;
  const originalBalance = balanceRows.find((balance) => balance.leaveType._id === String(leaveType._id));
  assert.ok(originalBalance);

  const negativeAdjustment = await request(`/leaves/balances/${originalBalance._id}/adjust`, admin, {
    method: 'PATCH',
    body: JSON.stringify({ amount: -365, reason: 'Must not create a negative balance' }),
  });
  assert.equal(negativeAdjustment.status, 409);
  assert.equal((await LeaveBalance.findById(originalBalance._id)).allocated, originalBalance.allocated);

  const adjustmentResponse = await request(`/leaves/balances/${originalBalance._id}/adjust`, admin, {
    method: 'PATCH',
    body: JSON.stringify({ amount: 0.5, reason: 'Balance correction' }),
  });
  assert.equal(adjustmentResponse.status, 201);
  const adjustment = (await adjustmentResponse.json()).data;
  const allocationHistoryResponse = await request(`/leaves/allocations?employeeId=${employeeOne._id}&year=${currentYear}`, admin);
  assert.equal(allocationHistoryResponse.status, 200);
  assert.ok((await allocationHistoryResponse.json()).data.some((item) => item._id === adjustment._id));

  const updateAdjustmentResponse = await request(`/leaves/allocations/${adjustment._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ amount: 1, reason: 'Corrected balance adjustment' }),
  });
  assert.equal(updateAdjustmentResponse.status, 200);
  const deleteAdjustmentResponse = await request(`/leaves/allocations/${adjustment._id}`, admin, { method: 'DELETE' });
  assert.equal(deleteAdjustmentResponse.status, 200);

  const allocation = await LeaveAllocation.findOne({ batchKey: 'test-batch-employee-two' });
  const updateAllocationResponse = await request(`/leaves/allocations/${allocation._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ amount: 3, reason: 'Updated annual grant' }),
  });
  assert.equal(updateAllocationResponse.status, 200);
  const cancelExistingPending = await request(`/leaves/applications/${otherPendingLeave._id}/status`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Cancelled', remarks: 'Closing request before balance cleanup' }),
  });
  assert.equal(cancelExistingPending.status, 200);
  const deleteAllocationResponse = await request(`/leaves/allocations/${allocation._id}`, admin, { method: 'DELETE' });
  assert.equal(deleteAllocationResponse.status, 200);

  const inconsistentPending = await LeaveApplication.create({
    employee: employeeTwo._id,
    leaveType: leaveType._id,
    startDate: new Date(`${currentYear}-09-10T00:00:00.000Z`),
    endDate: new Date(`${currentYear}-09-10T00:00:00.000Z`),
    days: 1,
    reason: 'Pending reservation consistency check',
    status: 'Pending',
    tenantId: 'default',
  });
  const inconsistentBalance = await LeaveBalance.findOne({
    employee: employeeTwo._id, leaveType: leaveType._id, year: currentYear,
  });
  inconsistentBalance.pending = 0;
  await inconsistentBalance.save();
  const inconsistentCancellation = await request(`/leaves/applications/${inconsistentPending._id}/status`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Cancelled', remarks: 'Check pending reservation' }),
  });
  assert.equal(inconsistentCancellation.status, 409);
  assert.equal((await LeaveApplication.findById(inconsistentPending._id)).status, 'Pending');
  assert.equal((await LeaveBalance.findById(inconsistentBalance._id)).pending, 0);

  const paginatedApplications = await request(`/leaves/applications?year=${currentYear}&page=1&limit=1`, admin);
  assert.equal(paginatedApplications.status, 200);
  assert.ok((await paginatedApplications.json()).pagination);
});

test('live leave updates require JWT authentication and reach authorized tenant clients', async () => {
  const socketUrl = baseUrl.replace(/\/api$/, '');
  const unauthenticated = createSocketClient(socketUrl, { autoConnect: false, reconnection: false });
  const rejected = new Promise((resolve) => unauthenticated.once('connect_error', (error) => resolve(error.message)));
  unauthenticated.connect();
  assert.equal(await rejected, 'Authentication required');
  unauthenticated.close();

  const subscriber = createSocketClient(socketUrl, {
    autoConnect: false,
    auth: { token: generateAccessToken(admin) },
    reconnection: false,
  });
  const connected = new Promise((resolve, reject) => {
    subscriber.once('connect', resolve);
    subscriber.once('connect_error', reject);
  });
  subscriber.connect();
  await connected;

  const updateReceived = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for leave update')), 2000);
    subscriber.once('leaves:changed', () => {
      clearTimeout(timeout);
      resolve();
    });
  });
  const typeResponse = await request('/leaves/types', admin, {
    method: 'POST',
    body: JSON.stringify({ name: 'Live Update Test Leave', code: 'LUT', duration: 0 }),
  });
  assert.equal(typeResponse.status, 201);
  await updateReceived;

  const employeeSubscriber = createSocketClient(socketUrl, {
    autoConnect: false,
    auth: { token: generateAccessToken(userOne) },
    reconnection: false,
  });
  const employeeConnected = new Promise((resolve, reject) => {
    employeeSubscriber.once('connect', resolve);
    employeeSubscriber.once('connect_error', reject);
  });
  employeeSubscriber.connect();
  await employeeConnected;

  const adminNotification = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for admin notification')), 2000);
    subscriber.once('notifications:new', (notification) => {
      clearTimeout(timeout);
      resolve(notification);
    });
  });
  const applicationResponse = await request('/employee-portal/leaves', userOne, {
    method: 'POST',
    body: JSON.stringify({
      leaveType: String(leaveType._id),
      startDate: `${currentYear}-06-10`,
      endDate: `${currentYear}-06-10`,
      reason: 'Live notification test',
    }),
  });
  assert.equal(applicationResponse.status, 201);
  const receivedAdminNotification = await adminNotification;
  assert.equal(receivedAdminNotification.title, 'Leave request submitted');

  const adminReadUpdate = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for notification read update')), 2000);
    subscriber.once('notifications:updated', (notification) => {
      clearTimeout(timeout);
      resolve(notification);
    });
  });
  const markReadResponse = await request(`/notifications/${receivedAdminNotification._id}/read`, admin, {
    method: 'PUT',
    body: JSON.stringify({}),
  });
  assert.equal(markReadResponse.status, 200);
  assert.equal((await adminReadUpdate).isRead, true);

  const employeeNotification = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for employee notification')), 2000);
    employeeSubscriber.once('notifications:new', (notification) => {
      clearTimeout(timeout);
      resolve(notification);
    });
  });
  const submitted = (await applicationResponse.json()).data;
  const approvalResponse = await request(`/leaves/applications/${submitted._id}/status`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Approved', remarks: 'Approved for live notification test' }),
  });
  assert.equal(approvalResponse.status, 200);
  assert.equal((await employeeNotification).title, 'Leave request approved');

  employeeSubscriber.close();
  subscriber.close();
});

test('employee can download only their paid payslip and cannot use broad payroll APIs', async () => {
  const ownResponse = await request(`/employee-portal/payroll/${ownPaidPayroll._id}/payslip`, userOne);
  assert.equal(ownResponse.status, 200);
  assert.match(ownResponse.headers.get('content-type'), /application\/pdf/);
  assert.equal(Buffer.from(await ownResponse.arrayBuffer()).subarray(0, 4).toString(), '%PDF');

  const otherResponse = await request(`/employee-portal/payroll/${otherPaidPayroll._id}/payslip`, userOne);
  assert.equal(otherResponse.status, 404);

  const payrollListResponse = await request('/payroll', userOne);
  assert.equal(payrollListResponse.status, 403);

  const adminOnlyEndpoints = [
    '/employees',
    '/departments',
    '/designations',
    '/attendance',
    '/leaves/applications',
    '/dashboard/summary',
    '/recruitment/jobs',
    '/settings',
  ];
  for (const endpoint of adminOnlyEndpoints) {
    const response = await request(endpoint, userOne);
    assert.equal(response.status, 403, `${endpoint} must not be accessible to an Employee user`);
  }

  const myAttendanceResponse = await request('/attendance/mine', userOne);
  assert.equal(myAttendanceResponse.status, 200);
  const myAttendance = await myAttendanceResponse.json();
  assert.equal(String(myAttendance.data.employee._id), String(employeeOne._id));
  assert.equal(String(myAttendance.data.attendance.employee), String(employeeOne._id));
});

test('admin payroll access remains available and employee login requires password setup', async () => {
  const adminPayrollResponse = await request('/payroll', admin);
  assert.equal(adminPayrollResponse.status, 200);

  const year = currentYear;
  const payrollMonth = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());
  const previewResponse = await request(
    `/payroll/preview?employeeId=${employeeOne._id}&month=${payrollMonth}&year=${year}`,
    admin
  );
  assert.equal(previewResponse.status, 200);
  const preview = (await previewResponse.json()).data;
  assert.ok(preview.absentDays >= 1);
  assert.ok(preview.eligibleDays >= 1);
  assert.ok(preview.adjustmentFactor >= 0 && preview.adjustmentFactor <= 1);
  for (const field of ['absentDays', 'paidLeaves', 'unpaidLeaves', 'holidays', 'weeklyOffs']) {
    assert.ok(Number.isFinite(preview[field]), `${field} must be present in the preview`);
  }

  const generationResponse = await request('/payroll/generate', admin, {
    method: 'POST',
    body: JSON.stringify({
      employeeId: String(employeeOne._id),
      month: payrollMonth,
      year,
      basicSalary: 1000,
    }),
  });
  assert.equal(generationResponse.status, 201);
  const generatedPayroll = (await generationResponse.json()).data;
  assert.equal(generatedPayroll.basicSalary, Number((1000 * preview.adjustmentFactor).toFixed(2)));
  assert.equal(generatedPayroll.attendanceSummary.payableDays, preview.payableDays);

  const approvalResponse = await request(`/payroll/${generatedPayroll._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Approved' }),
  });
  assert.equal(approvalResponse.status, 200);
  assert.equal((await approvalResponse.json()).data.status, 'Approved');

  const approvedEditResponse = await request(`/payroll/${generatedPayroll._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ basicSalary: 900 }),
  });
  assert.equal(approvedEditResponse.status, 400);

  const viewOnlyPayrollUser = await User.create({
    name: 'Payroll Viewer',
    email: 'payroll-viewer@example.test',
    password: 'Viewer@123',
    role: 'HR Executive',
    permissions: ['payroll:view'],
  });
  const deniedGeneration = await request('/payroll/generate', viewOnlyPayrollUser, {
    method: 'POST',
    body: JSON.stringify({
      employeeId: String(employeeOne._id),
      month: payrollMonth,
      year,
      basicSalary: 1000,
    }),
  });
  assert.equal(deniedGeneration.status, 403);

  const accountEmployee = await Employee.create({
    ...employeeData({ _id: new mongoose.Types.ObjectId(), email: 'new-employee@example.test' }, 'EMP-TEST-3', 'New Employee'),
    user: undefined,
  });
  const createAccountResponse = await request(`/employees/${accountEmployee._id}/account`, admin, {
    method: 'POST',
    body: JSON.stringify({ temporaryPassword: 'Temporary@123' }),
  });
  assert.equal(createAccountResponse.status, 201);
  const loginResponse = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'new-employee@example.test', password: 'Temporary@123' }),
  });
  assert.equal(loginResponse.status, 200);
  const login = await loginResponse.json();
  assert.equal(login.data.user.mustChangePassword, true);

  const blockedResponse = await fetch(`${baseUrl}/employee-portal`, {
    headers: { Authorization: `Bearer ${login.data.accessToken}` },
  });
  assert.equal(blockedResponse.status, 403);
  assert.equal((await blockedResponse.json()).code, 'PASSWORD_CHANGE_REQUIRED');

  const changeResponse = await fetch(`${baseUrl}/auth/change-password`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: 'Temporary@123',
      newPassword: 'Updated@123',
      confirmNewPassword: 'Updated@123',
    }),
  });
  assert.equal(changeResponse.status, 200);

  const updatedLoginResponse = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'new-employee@example.test', password: 'Updated@123' }),
  });
  const updatedLogin = await updatedLoginResponse.json();
  assert.equal(updatedLogin.data.user.mustChangePassword, false);
  const portalResponse = await fetch(`${baseUrl}/employee-portal`, {
    headers: { Authorization: `Bearer ${updatedLogin.data.accessToken}` },
  });
  assert.equal(portalResponse.status, 200);

  const deactivateResponse = await request(`/employees/${accountEmployee._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ employmentStatus: 'Inactive' }),
  });
  assert.equal(deactivateResponse.status, 200);
  const inactivePortalResponse = await fetch(`${baseUrl}/employee-portal`, {
    headers: { Authorization: `Bearer ${updatedLogin.data.accessToken}` },
  });
  assert.equal(inactivePortalResponse.status, 401);
});

test('logout succeeds when the request has no body', async () => {
  const response = await fetch(`${baseUrl}/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${generateAccessToken(userOne)}` },
  });

  assert.equal(response.status, 200);
  assert.equal((await response.json()).message, 'Logged out successfully');
});
