import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { app, server } from '../server.js';
import Employee from '../models/Employee.js';
import PasswordResetToken from '../models/PasswordResetToken.js';
import RefreshTokenSession from '../models/RefreshTokenSession.js';
import User from '../models/User.js';
import emailService from '../utils/email.js';
import { generateAccessToken, generateRefreshToken } from '../utils/generateToken.js';

process.env.JWT_SECRET = 'email-update-test-secret';
process.env.NODE_ENV = 'test';

const OLD_EMAIL = 'employee.old@example.test';
const NEW_EMAIL = 'employee.updated@example.test';
const EMPLOYEE_PASSWORD = 'EmailUpdatePass@123';
const sent = { reset: [], otp: [], confirmation: [] };
let memoryServer;
let baseUrl;
let admin;
let employeeUser;
let employee;
let existingResetToken;
let oldAccessToken;
let oldRefreshToken;

const request = (path, body, options = {}) => fetch(`${baseUrl}${path}`, {
  method: options.method || 'POST',
  headers: {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

const updateEmployeeEmail = (email) => request(
  `/employees/${employee._id}`,
  { email },
  { method: 'PUT', headers: { Authorization: `Bearer ${generateAccessToken(admin)}` } }
);

before(async () => {
  mock.method(emailService, 'sendPasswordResetEmail', async (email, link) => {
    sent.reset.push({ email, link });
  });
  mock.method(emailService, 'sendPasswordResetOtpEmail', async (email, otp) => {
    sent.otp.push({ email, otp });
  });
  mock.method(emailService, 'sendPasswordResetConfirmationEmail', async (email) => {
    sent.confirmation.push(email);
  });

  memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(memoryServer.getUri());
  admin = await User.create({
    name: 'Email Test Admin',
    email: 'email-admin@example.test',
    password: 'EmailAdminPass@123',
    role: 'Super Admin',
  });
  employeeUser = await User.create({
    name: 'Email Test Employee',
    email: OLD_EMAIL,
    password: EMPLOYEE_PASSWORD,
    role: 'Employee',
    permissions: ['employee-profile:view', 'employee-claims:view'],
    permissionsConfigured: true,
  });
  const secondEmployeeUser = await User.create({
    name: 'Second Employee',
    email: 'employee.second@example.test',
    password: 'SecondEmployeePass@123',
    role: 'Employee',
  });
  employee = await Employee.create({
    employeeCode: 'EMAIL-001',
    user: employeeUser._id,
    fullName: employeeUser.name,
    email: OLD_EMAIL,
    phone: '9876500001',
    department: new mongoose.Types.ObjectId(),
    designation: new mongoose.Types.ObjectId(),
    joiningDate: new Date('2024-01-01T00:00:00.000Z'),
    employmentStatus: 'Active',
  });
  await Employee.create({
    employeeCode: 'EMAIL-002',
    user: secondEmployeeUser._id,
    fullName: secondEmployeeUser.name,
    email: 'employee.second@example.test',
    phone: '9876500002',
    department: new mongoose.Types.ObjectId(),
    designation: new mongoose.Types.ObjectId(),
    joiningDate: new Date('2024-01-01T00:00:00.000Z'),
    employmentStatus: 'Active',
  });

  oldRefreshToken = generateRefreshToken(employeeUser);
  employeeUser.refreshToken = oldRefreshToken;
  await employeeUser.save();
  oldAccessToken = generateAccessToken(employeeUser);
  await RefreshTokenSession.create({
    user: employeeUser._id,
    tokenHash: crypto.createHash('sha256').update(oldRefreshToken).digest('hex'),
    expiresAt: new Date(Date.now() + 60_000),
  });

  existingResetToken = crypto.randomBytes(32).toString('hex');
  await PasswordResetToken.create({
    user: employeeUser._id,
    tokenHash: crypto.createHash('sha256').update(existingResetToken).digest('hex'),
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    otpHash: 'pending-otp-hash',
    otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  mock.restoreAll();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});

test('email updates validate addresses and reject duplicate employee or user emails', async () => {
  const invalidResponse = await updateEmployeeEmail('not-an-email');
  assert.equal(invalidResponse.status, 400);

  const duplicateUserResponse = await updateEmployeeEmail(admin.email);
  assert.equal(duplicateUserResponse.status, 409);

  const duplicateEmployeeResponse = await updateEmployeeEmail('employee.second@example.test');
  assert.equal(duplicateEmployeeResponse.status, 409);

  assert.equal((await Employee.findById(employee._id)).email, OLD_EMAIL);
  assert.equal((await User.findById(employeeUser._id)).email, OLD_EMAIL);
});

test('email changes synchronize transactionally and revoke sessions, reset links, and OTPs', async () => {
  const response = await updateEmployeeEmail(` ${NEW_EMAIL.toUpperCase()} `);
  assert.equal(response.status, 200);

  const updatedEmployee = await Employee.findById(employee._id);
  const updatedUser = await User.findById(employeeUser._id);
  assert.equal(updatedEmployee.email, NEW_EMAIL);
  assert.equal(updatedUser.email, NEW_EMAIL);
  assert.equal(updatedEmployee.user.toString(), updatedUser._id.toString());
  assert.equal(updatedUser.authVersion, 1);
  assert.equal(updatedUser.refreshToken, '');
  assert.equal(await updatedUser.matchPassword(EMPLOYEE_PASSWORD), true);
  assert.deepEqual(updatedUser.permissions, ['employee-profile:view', 'employee-claims:view']);
  assert.equal(updatedUser.permissionsConfigured, true);

  const resetRecord = await PasswordResetToken.findOne({
    tokenHash: crypto.createHash('sha256').update(existingResetToken).digest('hex'),
  });
  assert.ok(resetRecord.revokedAt);
  assert.equal(resetRecord.otpHash, null);
  assert.equal(resetRecord.otpExpiresAt, null);
  assert.ok((await RefreshTokenSession.findOne({ user: employeeUser._id })).revokedAt);

  const oldAccessResponse = await fetch(`${baseUrl}/auth/me`, {
    headers: { Authorization: `Bearer ${oldAccessToken}` },
  });
  assert.equal(oldAccessResponse.status, 401);
  assert.equal((await request('/auth/refresh', { refreshToken: oldRefreshToken })).status, 401);
});

test('employee edits persist and synchronize linked login profile details', async () => {
  const updatedProfile = {
    fullName: 'Updated Employee Name',
    phone: '9876500099',
  };
  const response = await request(
    `/employees/${employee._id}`,
    updatedProfile,
    { method: 'PUT', headers: { Authorization: `Bearer ${generateAccessToken(admin)}` } }
  );
  assert.equal(response.status, 200);

  const savedEmployee = await Employee.findById(employee._id);
  const savedUser = await User.findById(employeeUser._id);
  assert.equal(savedEmployee.fullName, updatedProfile.fullName);
  assert.equal(savedEmployee.phone, updatedProfile.phone);
  assert.equal(savedUser.name, updatedProfile.fullName);
  assert.equal(savedUser.phone, updatedProfile.phone);

  const reloadedResponse = await fetch(`${baseUrl}/employees/${employee._id}`, {
    headers: { Authorization: `Bearer ${generateAccessToken(admin)}` },
  });
  assert.equal(reloadedResponse.status, 200);
  const reloadedEmployee = (await reloadedResponse.json()).data;
  assert.equal(reloadedEmployee.fullName, updatedProfile.fullName);
  assert.equal(reloadedEmployee.phone, updatedProfile.phone);
});

test('old email login and reset requests fail while new email login and reset delivery use the updated address', async () => {
  const oldLogin = await request('/auth/login', { email: OLD_EMAIL, password: EMPLOYEE_PASSWORD });
  assert.equal(oldLogin.status, 401);

  const newLogin = await request('/auth/login', { email: NEW_EMAIL, password: EMPLOYEE_PASSWORD });
  assert.equal(newLogin.status, 200);
  const newAccessToken = (await newLogin.json()).data.accessToken;

  const oldReset = await request('/auth/forgot-password', { email: OLD_EMAIL });
  assert.equal(oldReset.status, 200);
  assert.equal(sent.reset.length, 0);

  const newReset = await request('/auth/forgot-password', { email: NEW_EMAIL });
  assert.equal(newReset.status, 200);
  assert.equal(sent.reset.length, 1);
  assert.equal(sent.reset[0].email, NEW_EMAIL);
  const resetUrl = new URL(sent.reset[0].link);
  const resetToken = resetUrl.searchParams.get('token');
  assert.equal(resetUrl.searchParams.get('email'), NEW_EMAIL);

  const otpResponse = await request('/auth/reset-password/request-otp', {
    email: NEW_EMAIL,
    token: resetToken,
    password: 'UpdatedMailOtp@123',
    confirmPassword: 'UpdatedMailOtp@123',
  });
  assert.equal(otpResponse.status, 200);
  assert.equal(sent.otp.length, 1);
  assert.equal(sent.otp[0].email, NEW_EMAIL);
  assert.match(sent.otp[0].otp, /^\d{6}$/);

  const oldEmailOtpResponse = await request('/auth/reset-password/request-otp', {
    email: OLD_EMAIL,
    token: resetToken,
    password: 'UpdatedMailOtp@123',
    confirmPassword: 'UpdatedMailOtp@123',
  });
  assert.equal(oldEmailOtpResponse.status, 400);
  assert.equal(sent.otp.length, 1);

  const employeePortalResponse = await fetch(`${baseUrl}/employee-portal`, {
    headers: { Authorization: `Bearer ${newAccessToken}` },
  });
  assert.equal(employeePortalResponse.status, 200);
  const portal = await employeePortalResponse.json();
  assert.equal(portal.data.employee.email, NEW_EMAIL);

  const resetPassword = 'EmailResetAfterUpdate@456';
  const completeResetResponse = await request('/auth/reset-password', {
    email: NEW_EMAIL,
    token: resetToken,
    otp: sent.otp[0].otp,
    password: resetPassword,
    confirmPassword: resetPassword,
  });
  assert.equal(completeResetResponse.status, 200);
  assert.deepEqual(sent.confirmation, [NEW_EMAIL]);
  assert.equal((await request('/auth/login', {
    email: NEW_EMAIL,
    password: EMPLOYEE_PASSWORD,
  })).status, 401);
  assert.equal((await request('/auth/login', {
    email: NEW_EMAIL,
    password: resetPassword,
  })).status, 200);
});
