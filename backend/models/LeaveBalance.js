import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const leaveBalanceSchema = createISTTimestampedSchema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    leaveType: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    year: { type: Number, required: true, min: 2000, max: 9999 },
    allocated: { type: Number, required: true, min: 0, default: 0 },
    carriedForward: { type: Number, min: 0, default: 0 },
    carryForwardExpiresAt: { type: Date, default: null },
    used: { type: Number, min: 0, default: 0 },
    pending: { type: Number, min: 0, default: 0 },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

leaveBalanceSchema.index(
  { employee: 1, leaveType: 1, year: 1 },
  { unique: true, name: 'employee_leave_type_year_unique' }
);
leaveBalanceSchema.index({ tenantId: 1, year: 1, employee: 1 });
leaveBalanceSchema.virtual('available').get(function getAvailable() {
  const carriedForward = this.carryForwardExpiresAt && this.carryForwardExpiresAt < new Date()
    ? 0
    : this.carriedForward;
  return Math.max(0, this.allocated + carriedForward - this.used - this.pending);
});
leaveBalanceSchema.set('toJSON', { virtuals: true });
leaveBalanceSchema.set('toObject', { virtuals: true });

export default mongoose.model('LeaveBalance', leaveBalanceSchema);
