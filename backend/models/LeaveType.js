import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const leaveTypeSchema = createISTTimestampedSchema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true },
    duration: { type: Number, required: true },
    isPaid: { type: Boolean, default: true },
    description: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    carryForward: { type: Boolean, default: false },
    maxCarryForward: { type: Number, min: 0, default: 0 },
    carryForwardExpiryMonths: { type: Number, min: 1, max: 12, default: 12 },
    maxDaysPerRequest: { type: Number, min: 0, default: 0 },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

leaveTypeSchema.index({ tenantId: 1, code: 1 }, { unique: true, name: 'tenant_leave_code_unique' });

export default mongoose.model('LeaveType', leaveTypeSchema);
