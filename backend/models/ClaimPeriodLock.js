import mongoose from 'mongoose';

const claimPeriodLockSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    policy: { type: mongoose.Schema.Types.ObjectId, ref: 'ClaimPolicy', required: true },
    periodStart: { type: Date, required: true },
    lockedUntil: { type: Date, default: null },
    lockToken: { type: String, default: '' },
  },
  { timestamps: true }
);

claimPeriodLockSchema.index(
  { tenantId: 1, employee: 1, policy: 1, periodStart: 1 },
  { unique: true }
);

export default mongoose.model('ClaimPeriodLock', claimPeriodLockSchema);
