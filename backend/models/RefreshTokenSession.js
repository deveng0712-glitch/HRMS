import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const refreshTokenSessionSchema = createISTTimestampedSchema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true, index: true },
    revokedAt: { type: Date, default: null },
    userAgent: { type: String, default: '' },
    ipAddress: { type: String, default: '' },
  },
  { timestamps: true }
);

export default mongoose.model('RefreshTokenSession', refreshTokenSessionSchema);
