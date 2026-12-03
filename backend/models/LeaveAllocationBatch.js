import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const leaveAllocationBatchSchema = createISTTimestampedSchema(
  {
    batchKey: { type: String, required: true },
    leaveType: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    year: { type: Number, required: true },
    amount: { type: Number, required: true },
    employees: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true }],
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

leaveAllocationBatchSchema.index({ tenantId: 1, batchKey: 1 }, { unique: true, name: 'tenant_allocation_batch_key_unique' });

export default mongoose.model('LeaveAllocationBatch', leaveAllocationBatchSchema);
