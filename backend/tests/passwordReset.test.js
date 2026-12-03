import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { app, server } from '../server.js';
import emailService from '../utils/email.js';
import PasswordResetToken from '../models/PasswordResetToken.js';
import RefreshTokenSession from '../models/RefreshTokenSession.js';
import User from '../models/User.js';
import { generateAccessToken, generateRefreshToken } from '../utils/generateToken.js';

process.env.JWT_SECRET = 'password-reset-test-secret';
process.env.NODE_ENV = 'test';

const ORIGINAL_PASSWORD = 'OriginalPass@123';
const ADMIN_NEW_PASSWORD = 'NewAdminPass@456';
const EMPLOYEE_NEW_PASSWORD = 'NewEmployeePass@456';
const GENERIC_MESSAGE = 'If an active account exists for that email, a password reset link has been sent.';
const sent = { resetLinks: [], otps: [], confirmations: [] };
let memoryServer;
let baseUrl;
let admin;
let employee;
let inactiveUser;
let adminRefreshToken;
let adminLink;
let employeeLink;

const request = (path, body, options = {}) => fetch(`${baseUrl}${path}`, {
  method: options.method || 'POST',
  headers: {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

const linkData = (resetLink) => {
  const link = new URL(resetLink);
  return { token: link.searchParams.get('token'), email: link.searchParams.get('email') };
};

const requestOtp = (link, password, confirmPassword = password) => request(
  '/auth/reset-password/request-otp',
  { ...link, password, confirmPassword }
);

const verifyOtp = (link, otp, password) => request('/auth/reset-password', {
  ...link,
  otp,
  password,
  confirmPassword: password,
});

before(async () => {
  mock.method(emailService, 'sendPasswordResetEmail', async (email, resetLink) => {
    sent.resetLinks.push({ email, resetLink });
  });
  mock.method(emailService, 'sendPasswordResetOtpEmail', async (email, otp) => {
    sent.otps.push({ email, otp });
  });
  mock.method(emailService, 'sendPasswordResetConfirmationEmail', async (email) => {
    sent.confirmations.push(email);
  });

  memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(memoryServer.getUri());
  [admin, employee, inactiveUser] = await User.create([
    { name: 'Reset Admin', email: 'reset-admin@example.test', password: ORIGINAL_PASSWORD, role: 'HR Admin' },
    { name: 'Reset Employee', email: 'reset-employee@example.test', password: ORIGINAL_PASSWORD, role: 'Employee' },
    {
      name: 'Inactive Reset User',
      email: 'inactive-reset@example.test',
      password: ORIGINAL_PASSWORD,
      role: 'Employee',
      isActive: false,
    },
  ]);
  adminRefreshToken = generateRefreshToken(admin);
  admin.refreshToken = adminRefreshToken;
  await admin.save();
  await RefreshTokenSession.create({
    user: admin._id,
    tokenHash: crypto.createHash('sha256').update(adminRefreshToken).digest('hex'),
    expiresAt: new Date(Date.now() + 60_000),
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

test('forgot password validates email, hides account existence, and emails unique hashed links', async () => {
  const invalid = await request('/auth/forgot-password', { email: 'not-an-email' });
  assert.equal(invalid.status, 400);

  const adminResponse = await request('/auth/forgot-password', { email: admin.email });
  assert.equal(adminResponse.status, 200);
  assert.equal((await adminResponse.json()).message, GENERIC_MESSAGE);
  adminLink = linkData(sent.resetLinks.at(-1).resetLink);
  assert.equal(sent.resetLinks.at(-1).email, admin.email);
  const adminRecord = await PasswordResetToken.findOne({ user: admin._id });
  assert.equal(adminRecord.tokenHash, crypto.createHash('sha256').update(adminLink.token).digest('hex'));
  assert.notEqual(adminRecord.tokenHash, adminLink.token);
  assert.ok(Math.abs(
    adminRecord.expiresAt.getTime() - adminRecord.createdAt.getTime() - 15 * 60 * 1000
  ) < 1000);

  const employeeResponse = await request('/auth/forgot-password', { email: employee.email });
  assert.equal(employeeResponse.status, 200);
  assert.equal((await employeeResponse.json()).message, GENERIC_MESSAGE);
  employeeLink = linkData(sent.resetLinks.at(-1).resetLink);
  assert.equal(sent.resetLinks.at(-1).email, employee.email);

  for (const email of ['unknown-reset@example.test', inactiveUser.email]) {
    const response = await request('/auth/forgot-password', { email });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).message, GENERIC_MESSAGE);
  }
  assert.equal(sent.resetLinks.length, 2);

  const rateLimited = await request('/auth/forgot-password', { email: 'unknown-reset@example.test' });
  assert.equal(rateLimited.status, 429);
});

test('Admin reset requires a delivered OTP, permits cooldown-controlled resend, and invalidates sessions', async () => {
  const oldAccessToken = generateAccessToken(admin);
  const initialPassword = admin.password;
  const firstOtpResponse = await requestOtp(adminLink, ADMIN_NEW_PASSWORD);
  assert.equal(firstOtpResponse.status, 200);
  const firstOtpBody = await firstOtpResponse.json();
  assert.equal('otp' in firstOtpBody, false);
  assert.equal('token' in firstOtpBody, false);
  assert.equal(firstOtpBody.otpExpiresInSeconds, 300);
  assert.equal(firstOtpBody.resendAfterSeconds, 60);
  const initialOtp = sent.otps.at(-1).otp;
  assert.match(initialOtp, /^\d{6}$/);

  const storedRecord = await PasswordResetToken.findOne({ user: admin._id, usedAt: null });
  assert.notEqual(storedRecord.otpHash, initialOtp);
  assert.equal(storedRecord.otpHash.length, 64);

  const cooldownResponse = await request('/auth/reset-password/resend-otp', adminLink);
  assert.equal(cooldownResponse.status, 429);
  assert.ok((await cooldownResponse.json()).retryAfterSeconds > 0);

  storedRecord.otpResendAvailableAt = new Date(Date.now() - 1000);
  await storedRecord.save();
  const resendResponse = await request('/auth/reset-password/resend-otp', adminLink);
  assert.equal(resendResponse.status, 200);
  const currentOtp = sent.otps.at(-1).otp;
  assert.notEqual(currentOtp, initialOtp);
  assert.equal((await verifyOtp(adminLink, initialOtp, ADMIN_NEW_PASSWORD)).status, 400);

  const wrongOtp = currentOtp === '000000' ? '999999' : '000000';
  const wrongResponse = await verifyOtp(adminLink, wrongOtp, ADMIN_NEW_PASSWORD);
  assert.equal(wrongResponse.status, 400);
  assert.equal((await User.findById(admin._id)).password, initialPassword);

  const successResponse = await verifyOtp(adminLink, currentOtp, ADMIN_NEW_PASSWORD);
  assert.equal(successResponse.status, 200);
  const successBody = await successResponse.json();
  assert.equal(successBody.success, true);
  assert.equal(successBody.confirmationEmailSent, true);
  assert.deepEqual(sent.confirmations, [admin.email]);

  const updatedAdmin = await User.findById(admin._id);
  assert.equal(await updatedAdmin.matchPassword(ADMIN_NEW_PASSWORD), true);
  assert.equal(updatedAdmin.authVersion, 1);
  assert.equal(updatedAdmin.refreshToken, '');
  assert.ok((await RefreshTokenSession.findOne({ user: admin._id })).revokedAt);
  assert.equal((await PasswordResetToken.findOne({ tokenHash: crypto.createHash('sha256').update(adminLink.token).digest('hex') })).usedAt instanceof Date, true);

  const oldAccessResponse = await fetch(`${baseUrl}/auth/me`, {
    headers: { Authorization: `Bearer ${oldAccessToken}` },
  });
  assert.equal(oldAccessResponse.status, 401);
  assert.equal((await request('/auth/refresh', { refreshToken: adminRefreshToken })).status, 401);

  const replayResponse = await verifyOtp(adminLink, currentOtp, ADMIN_NEW_PASSWORD);
  assert.equal(replayResponse.status, 400);

  const loginResponse = await request('/auth/login', { email: admin.email, password: ADMIN_NEW_PASSWORD });
  assert.equal(loginResponse.status, 200);
});

test('Employee reset completes with OTP and the new password works for login', async () => {
  const oldAccessToken = generateAccessToken(employee);
  const codeResponse = await requestOtp(employeeLink, EMPLOYEE_NEW_PASSWORD);
  assert.equal(codeResponse.status, 200);
  const otp = sent.otps.at(-1).otp;
  const resetResponse = await verifyOtp(employeeLink, otp, EMPLOYEE_NEW_PASSWORD);
  assert.equal(resetResponse.status, 200);

  const updatedEmployee = await User.findById(employee._id);
  assert.equal(await updatedEmployee.matchPassword(EMPLOYEE_NEW_PASSWORD), true);
  assert.equal(updatedEmployee.role, 'Employee');
  const oldAccessResponse = await fetch(`${baseUrl}/auth/me`, {
    headers: { Authorization: `Bearer ${oldAccessToken}` },
  });
  assert.equal(oldAccessResponse.status, 401);

  const loginResponse = await request('/auth/login', {
    email: employee.email,
    password: EMPLOYEE_NEW_PASSWORD,
  });
  assert.equal(loginResponse.status, 200);
});

test('expired reset links and expired OTPs cannot reset a password; wrong codes are attempt-limited', async () => {
  const expiredToken = crypto.randomBytes(32).toString('hex');
  await PasswordResetToken.create({
    user: admin._id,
    tokenHash: crypto.createHash('sha256').update(expiredToken).digest('hex'),
    expiresAt: new Date(Date.now() - 1000),
  });
  const expiredLinkResponse = await verifyOtp(
    { email: admin.email, token: expiredToken },
    '123456',
    'ExpiredPass@123'
  );
  assert.equal(expiredLinkResponse.status, 400);

  const token = crypto.randomBytes(32).toString('hex');
  await PasswordResetToken.create({
    user: admin._id,
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });
  const link = { email: admin.email, token };
  const codeResponse = await requestOtp(link, 'AttemptLimit@123');
  assert.equal(codeResponse.status, 200);
  const otp = sent.otps.at(-1).otp;
  const record = await PasswordResetToken.findOne({ tokenHash: crypto.createHash('sha256').update(token).digest('hex') });
  const passwordHashBeforeAttempts = (await User.findById(admin._id)).password;
  record.otpExpiresAt = new Date(Date.now() - 1000);
  await record.save();
  assert.equal((await verifyOtp(link, otp, 'AttemptLimit@123')).status, 400);
  record.otpExpiresAt = new Date(Date.now() + 5 * 60 * 1000);
  await record.save();

  const wrongOtp = otp === '000000' ? '999999' : '000000';
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await verifyOtp(link, wrongOtp, 'AttemptLimit@123');
    assert.equal(response.status, attempt === 5 ? 429 : 400);
  }
  const exhaustedRecord = await PasswordResetToken.findById(record._id);
  assert.ok(exhaustedRecord.revokedAt);
  assert.equal(exhaustedRecord.otpHash, null);
  assert.equal((await User.findById(admin._id)).password, passwordHashBeforeAttempts);
});

test('OTP send rate limit applies to reset link requests', async () => {
  const response = await request('/auth/reset-password/request-otp', {
    email: admin.email,
    token: '0'.repeat(64),
    password: 'RateLimit@123',
    confirmPassword: 'RateLimit@123',
  });
  assert.equal(response.status, 429);
});
