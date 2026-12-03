import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const leaveAllocationSchema = createISTTimestampedSchema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    leaveType: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    year: { type: Number, required: true },
    amount: { type: Number, required: true },
    reason: { type: String, trim: true, default: '' },
    source: { type: String, enum: ['Manual', 'Bulk', 'Policy', 'Adjustment', 'Carry Forward'], default: 'Manual' },
    batchKey: { type: String, default: undefined },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

leaveAllocationSchema.index({ tenantId: 1, employee: 1, leaveType: 1, year: 1, createdAt: -1 });
leaveAllocationSchema.index(
  { tenantId: 1, batchKey: 1, employee: 1, leaveType: 1, year: 1 },
  { unique: true, partialFilterExpression: { batchKey: { $type: 'string' } }, name: 'allocation_batch_employee_unique' }
);

export default mongoose.model('LeaveAllocation', leaveAllocationSchema);
