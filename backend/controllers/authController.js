import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import RefreshTokenSession from '../models/RefreshTokenSession.js';
import { generateAccessToken, generateRefreshToken } from '../utils/generateToken.js';
import { isPasswordStrong } from '../utils/password.js';
import { notifyUsers } from '../services/notificationService.js';

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const register = async (req, res) => {
  const { name, email, password, role, permissions } = req.body;

  const normalizedEmail = normalizeEmail(email);
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    return res.status(400).json({ success: false, message: 'User already exists' });
  }

  const user = await User.create({
    name,
    email: normalizedEmail,
    password,
    role: role || 'Employee',
    permissions: permissions || [],
  });

  res.status(201).json({
    success: true,
    message: 'User created successfully',
    data: { user },
  });
};

export const login = async (req, res) => {
  const { email, password } = req.body;
  const normalizedEmail = normalizeEmail(email);
  if (
    !normalizedEmail
    || normalizedEmail.length > 254
    || typeof password !== 'string'
    || password.length > 128
  ) {
    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  }
  const escapedEmail = normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const user = await User.findOne({
    $or: [{ email: normalizedEmail }, { name: { $regex: new RegExp(`^${escapedEmail}$`, 'i') } }],
  });

  if (!user) {
    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  }

  if (!user.isActive) {
    return res.status(403).json({ success: false, message: 'Your account is inactive. Please contact your administrator.' });
  }

  const isMatch = await user.matchPassword(password);
  if (!isMatch) {
    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  }

  const refreshToken = generateRefreshToken(user);
  const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

  await RefreshTokenSession.create({
    user: user._id,
    tokenHash,
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
  });

  user.lastLogin = new Date();
  user.refreshToken = refreshToken;
  await user.save();

  const accessToken = generateAccessToken(user);

  res.json({
    success: true,
    data: {
      user,
      accessToken,
      refreshToken,
    },
  });
};

export const logout = async (req, res) => {
  const providedToken = req.body?.refreshToken;
  const user = req.user;

  const tokenToRevoke = providedToken || user.refreshToken;
  if (tokenToRevoke) {
    const tokenHash = crypto.createHash('sha256').update(tokenToRevoke).digest('hex');
    await RefreshTokenSession.updateMany(
      { user: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    await RefreshTokenSession.deleteMany({ user: user._id, tokenHash });
  }

  user.refreshToken = '';
  await user.save();

  res.json({ success: true, message: 'Logged out successfully' });
};

export const refreshToken = async (req, res) => {
  const { refreshToken: token } = req.body;

  if (!token) {
    return res.status(401).json({ success: false, message: 'Refresh token required' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
    const user = await User.findById(decoded.id);
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const session = user
      ? await RefreshTokenSession.findOne({
        user: user._id,
        tokenHash,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      })
      : null;

    if (
      !user
      || user.refreshToken !== token
      || (decoded.authVersion || 0) !== (user.authVersion || 0)
      || !session
    ) {
      return res.status(401).json({ success: false, message: 'Invalid refresh token' });
    }

    const accessToken = generateAccessToken(user);
    res.json({ success: true, data: { accessToken } });
  } catch {
    res.status(401).json({ success: false, message: 'Refresh token expired or invalid' });
  }
};

export const getMe = async (req, res) => {
  res.json({ success: true, data: req.user });
};

export const changePassword = async (req, res) => {
  const { currentPassword, newPassword, confirmNewPassword } = req.body;
  const user = await User.findById(req.user._id);

  if (!currentPassword || !newPassword || !confirmNewPassword) {
    return res.status(400).json({ success: false, message: 'All password fields are required.' });
  }

  const isMatch = await user.matchPassword(currentPassword);
  if (!isMatch) {
    return res.status(400).json({ success: false, message: 'Current password is incorrect' });
  }

  if (newPassword !== confirmNewPassword) {
    return res.status(400).json({ success: false, message: 'New password and confirmation must match.' });
  }

  if (!isPasswordStrong(newPassword)) {
    return res.status(400).json({
      success: false,
      message: 'New password must be at least 8 characters and include uppercase, lowercase, number, and special character.',
    });
  }

  const sameAsOld = await user.matchPassword(newPassword);
  if (sameAsOld) {
    return res.status(400).json({ success: false, message: 'New password must be different from the current password.' });
  }

  user.password = newPassword;
  user.mustChangePassword = false;
  user.authVersion = (user.authVersion || 0) + 1;
  user.refreshToken = '';
  await user.save();
  await RefreshTokenSession.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });

  await notifyUsers({
    io: req.app.get('io'), userIds: [user._id], tenantId: user.tenantId,
    title: 'Password changed', message: 'Your account password was changed.',
    type: 'success',
  });
  res.json({ success: true, message: 'Password updated successfully. Please sign in again.' });
};
