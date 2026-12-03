import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const leaveApplicationSchema = createISTTimestampedSchema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    leaveType: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    days: { type: Number, required: true },
    leaveUnit: { type: String, enum: ['Full Day', 'Half Day'], default: 'Full Day' },
    halfDayPeriod: { type: String, enum: ['Morning', 'Afternoon', null], default: null },
    reason: { type: String, default: '' },
    remarks: { type: String, default: '' },
    submittedAt: { type: Date, default: Date.now, immutable: true },
    approvedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    statusUpdatedAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected', 'Cancelled'],
      default: 'Pending',
    },
    approver: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

leaveApplicationSchema.index({ tenantId:  1, employee: 1, startDate: 1, endDate: 1 });

export default mongoose.model('LeaveApplication', leaveApplicationSchema);
