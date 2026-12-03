import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  login,
  refreshToken,
  getMe,
  changePassword,
  logout,
  register,
} from '../controllers/authController.js';
import {
  forgotPassword,
  requestPasswordResetOtp,
  resendPasswordResetOtp,
  resetPassword,
} from '../controllers/passwordResetController.js';
import protect from '../middleware/auth.js';
import requireProfileEditPermission from '../middleware/requireProfileEditPermission.js';
import authorize from '../middleware/authorize.js';

const router = express.Router();
const passwordResetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many password reset requests. Please try again later.' },
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many unsuccessful login attempts. Please try again later.' },
});
const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many verification code requests. Please try again later.' },
});
const otpVerificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many verification attempts. Please try again later.' },
});

router.post('/register', protect, authorize('Super Admin'), register);
router.post('/login', loginLimiter, login);
router.post('/forgot-password', passwordResetRequestLimiter, forgotPassword);
router.post('/reset-password/request-otp', otpRequestLimiter, requestPasswordResetOtp);
router.post('/reset-password/resend-otp', otpRequestLimiter, resendPasswordResetOtp);
router.post('/reset-password', otpVerificationLimiter, resetPassword);
router.post('/refresh', refreshToken);
router.post('/logout', protect, logout);
router.get('/me', protect, getMe);
router.put('/change-password', protect, requireProfileEditPermission, changePassword);

export default router;
