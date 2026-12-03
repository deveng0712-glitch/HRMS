import crypto from 'node:crypto';
import mongoose from 'mongoose';
import PasswordResetToken from '../models/PasswordResetToken.js';
import RefreshTokenSession from '../models/RefreshTokenSession.js';
import User from '../models/User.js';
import emailService from '../utils/email.js';
import { isPasswordStrong } from '../utils/password.js';
import { notifyUsers } from '../services/notificationService.js';

const RESET_LINK_TTL_MS = 15 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const MAX_OTP_SENDS = 3;
const GENERIC_FORGOT_MESSAGE = 'If an active account exists for that email, your reset request has been received.';
const INVALID_RESET_MESSAGE = 'This password reset link is invalid or expired.';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();
const hashResetToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const hashOtp = (otp) => {
  const secret = process.env.PASSWORD_RESET_OTP_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('Password reset OTP signing secret is not configured.');
  return crypto.createHmac('sha256', secret).update(otp).digest('hex');
};

const tokensMatch = (providedOtp, storedHash) => {
  if (!storedHash) return false;
  const providedHash = Buffer.from(hashOtp(providedOtp), 'hex');
  const expectedHash = Buffer.from(storedHash, 'hex');
  return providedHash.length === expectedHash.length
    && crypto.timingSafeEqual(providedHash, expectedHash);
};

const getClientBaseUrl = () => {
  const configuredUrl = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '');
  const parsedUrl = new URL(configuredUrl);
  if (process.env.NODE_ENV === 'production' && parsedUrl.protocol !== 'https:') {
    throw new Error('CLIENT_URL must use HTTPS in production.');
  }
  return parsedUrl.origin;
};

const findResetContext = async (email, token, now = new Date()) => {
  if (!EMAIL_PATTERN.test(email) || !/^[a-f0-9]{64}$/i.test(token || '')) return null;

  const user = await User.findOne({ email, isActive: true });
  if (!user) return null;

  const resetRecord = await PasswordResetToken.findOne({
    user: user._id,
    tokenHash: hashResetToken(token),
    usedAt: null,
    revokedAt: null,
    expiresAt: { $gt: now },
  }).sort({ createdAt: -1 });
  return resetRecord ? { user, resetRecord } : null;
};

const validatePassword = (password, confirmPassword) => {
  if (!password || !confirmPassword || password !== confirmPassword) {
    return 'Password and confirmation must match.';
  }
  if (!isPasswordStrong(password)) {
    return 'Password must be at least 8 characters and include uppercase, lowercase, number, and special character.';
  }
  return '';
};

export const forgotPassword = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
  }

  const user = await User.findOne({ email, isActive: true });
  if (!user) {
    return res.status(200).json({ success: true, message: GENERIC_FORGOT_MESSAGE });
  }

  const now = new Date();
  const resetToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashResetToken(resetToken);
  await PasswordResetToken.updateMany(
    { user: user._id, usedAt: null, revokedAt: null },
    { $set: { revokedAt: now, otpHash: null, otpExpiresAt: null } }
  );
  await PasswordResetToken.create({
    user: user._id,
    tokenHash,
    expiresAt: new Date(now.getTime() + RESET_LINK_TTL_MS),
  });

  const resetUrl = new URL('/reset-password', `${getClientBaseUrl()}/`);
  resetUrl.searchParams.set('token', resetToken);
  resetUrl.searchParams.set('email', user.email);
  try {
    await emailService.sendPasswordResetEmail(user.email, resetUrl.toString());
  } catch (error) {
    if (!error.code) throw error;
  }

  return res.status(200).json({ success: true, message: GENERIC_FORGOT_MESSAGE });
};

const sendResetOtp = async (req, res, isResend) => {
  const email = normalizeEmail(req.body.email);
  const token = String(req.body.token || '');
  const now = new Date();
  const context = await findResetContext(email, token, now);
  if (!context) {
    return res.status(400).json({ success: false, message: INVALID_RESET_MESSAGE });
  }

  const { user, resetRecord } = context;
  if (resetRecord.otpAttempts >= MAX_OTP_ATTEMPTS) {
    resetRecord.revokedAt = now;
    resetRecord.otpHash = null;
    await resetRecord.save();
    return res.status(429).json({ success: false, message: 'Too many verification attempts. Request a new reset link.' });
  }

  if (!isResend && resetRecord.otpSendCount > 0) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil(((resetRecord.otpResendAvailableAt || now).getTime() - now.getTime()) / 1000)
    );
    return res.status(429).json({
      success: false,
      message: 'A verification code was already sent. Use the resend option when it becomes available.',
      retryAfterSeconds,
    });
  }
  if (isResend && resetRecord.otpSendCount === 0) {
    return res.status(400).json({ success: false, message: 'Request a verification code first.' });
  }
  if (isResend && resetRecord.otpResendAvailableAt > now) {
    const retryAfterSeconds = Math.ceil((resetRecord.otpResendAvailableAt.getTime() - now.getTime()) / 1000);
    return res.status(429).json({
      success: false,
      message: 'Please wait before requesting another verification code.',
      retryAfterSeconds,
    });
  }
  if (isResend && resetRecord.otpSendCount >= MAX_OTP_SENDS) {
    return res.status(429).json({
      success: false,
      message: 'The maximum number of verification codes was reached. Request a new reset link.',
    });
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const previousOtpSendCount = resetRecord.otpSendCount;
  const previousResendAvailableAt = resetRecord.otpResendAvailableAt;
  resetRecord.otpHash = hashOtp(otp);
  resetRecord.otpExpiresAt = new Date(now.getTime() + OTP_TTL_MS);
  resetRecord.otpResendAvailableAt = new Date(now.getTime() + OTP_RESEND_COOLDOWN_MS);
  resetRecord.otpSendCount += 1;
  await resetRecord.save();

  try {
    await emailService.sendPasswordResetOtpEmail(user.email, otp);
  } catch (error) {
    resetRecord.otpHash = null;
    resetRecord.otpExpiresAt = null;
    if (!isResend) {
      resetRecord.otpSendCount = previousOtpSendCount;
      resetRecord.otpResendAvailableAt = previousResendAvailableAt;
    }
    await resetRecord.save();
    if (!error.code) throw error;
    return res.status(503).json({
      success: false,
      message: 'Unable to send a verification code right now. Please try again later.',
    });
  }

  return res.json({
    success: true,
    message: 'A verification code has been sent to your registered email address.',
    otpExpiresInSeconds: OTP_TTL_MS / 1000,
    resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
  });
};

export const requestPasswordResetOtp = (req, res) => sendResetOtp(req, res, false);
export const resendPasswordResetOtp = (req, res) => sendResetOtp(req, res, true);

export const resetPassword = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const token = String(req.body.token || '');
  const otp = String(req.body.otp || '');
  const passwordError = validatePassword(req.body.password, req.body.confirmPassword);

  if (passwordError) {
    return res.status(400).json({ success: false, message: passwordError });
  }
  if (!/^\d{6}$/.test(otp)) {
    return res.status(400).json({ success: false, message: 'Enter the six-digit verification code.' });
  }

  const now = new Date();
  const context = await findResetContext(email, token, now);
  if (!context) {
    return res.status(400).json({ success: false, message: INVALID_RESET_MESSAGE });
  }

  const { resetRecord } = context;
  if (!resetRecord.otpHash) {
    return res.status(400).json({ success: false, message: 'Request a new verification code.' });
  }
  if (!resetRecord.otpExpiresAt || resetRecord.otpExpiresAt <= now) {
    return res.status(400).json({ success: false, message: 'The verification code expired. Request a new code.' });
  }
  if (resetRecord.otpAttempts >= MAX_OTP_ATTEMPTS) {
    resetRecord.revokedAt = now;
    resetRecord.otpHash = null;
    await resetRecord.save();
    return res.status(429).json({ success: false, message: 'Too many verification attempts. Request a new reset link.' });
  }

  if (!tokensMatch(otp, resetRecord.otpHash)) {
    const updatedRecord = await PasswordResetToken.findOneAndUpdate(
      { _id: resetRecord._id, usedAt: null, revokedAt: null, otpAttempts: { $lt: MAX_OTP_ATTEMPTS } },
      { $inc: { otpAttempts: 1 } },
      { returnDocument: 'after' }
    );
    if (updatedRecord?.otpAttempts >= MAX_OTP_ATTEMPTS) {
      updatedRecord.revokedAt = now;
      updatedRecord.otpHash = null;
      await updatedRecord.save();
      return res.status(429).json({ success: false, message: 'Too many verification attempts. Request a new reset link.' });
    }
    return res.status(400).json({ success: false, message: 'The verification code is incorrect.' });
  }

  const session = await mongoose.startSession();
  let resetUser;
  try {
    await session.withTransaction(async () => {
      const currentRecord = await PasswordResetToken.findOne({
        _id: resetRecord._id,
        user: context.user._id,
        tokenHash: hashResetToken(token),
        usedAt: null,
        revokedAt: null,
        expiresAt: { $gt: now },
        otpHash: hashOtp(otp),
        otpExpiresAt: { $gt: now },
        otpAttempts: { $lt: MAX_OTP_ATTEMPTS },
      }).session(session);
      if (!currentRecord) {
        const error = new Error(INVALID_RESET_MESSAGE);
        error.statusCode = 400;
        throw error;
      }

      const user = await User.findOne({
        _id: context.user._id,
        email,
        isActive: true,
      }).session(session);
      if (!user) {
        const error = new Error(INVALID_RESET_MESSAGE);
        error.statusCode = 400;
        throw error;
      }

      user.password = req.body.password;
      user.mustChangePassword = false;
      user.authVersion = (user.authVersion || 0) + 1;
      user.refreshToken = '';
      await user.save({ session });

      currentRecord.usedAt = now;
      currentRecord.otpHash = null;
      currentRecord.otpExpiresAt = null;
      await currentRecord.save({ session });
      await PasswordResetToken.updateMany(
        { user: user._id, _id: { $ne: currentRecord._id }, usedAt: null, revokedAt: null },
        { $set: { revokedAt: now, otpHash: null, otpExpiresAt: null } },
        { session }
      );
      await RefreshTokenSession.updateMany(
        { user: user._id, revokedAt: null },
        { $set: { revokedAt: now } },
        { session }
      );
      resetUser = { id: String(user._id), email: user.email, tenantId: user.tenantId };
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    throw error;
  } finally {
    await session.endSession();
  }

  const io = req.app.get('io');
  await notifyUsers({
    io,
    userIds: [resetUser.id],
    tenantId: resetUser.tenantId,
    title: 'Password changed',
    message: 'Your account password was changed.',
    type: 'success',
  });
  io?.in(`permissions:${resetUser.id}`).disconnectSockets(true);

  let confirmationEmailSent = true;
  try {
    await emailService.sendPasswordResetConfirmationEmail(resetUser.email);
  } catch {
    confirmationEmailSent = false;
  }

  return res.json({
    success: true,
    confirmationEmailSent,
    message: confirmationEmailSent
      ? 'Password reset successfully. You can now sign in.'
      : 'Password reset successfully, but the confirmation email could not be delivered. You can now sign in.',
  });
};
