import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const passwordResetTokenSchema = createISTTimestampedSchema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true, index: true },
    otpHash: { type: String, default: null },
    otpExpiresAt: { type: Date, default: null },
    otpAttempts: { type: Number, default: 0 },
    otpSendCount: { type: Number, default: 0 },
    otpResendAvailableAt: { type: Date, default: null },
    usedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export default mongoose.model('PasswordResetToken', passwordResetTokenSchema);
