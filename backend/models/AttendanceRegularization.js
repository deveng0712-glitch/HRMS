import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const attendanceRegularizationSchema = createISTTimestampedSchema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    attendance: { type: mongoose.Schema.Types.ObjectId, ref: 'Attendance', default: null },
    date: { type: Date, required: true },
    requestedStatus: {
      type: String,
      enum: ['Full Day Present', 'First Half Present', 'Second Half Present'],
      required: true,
    },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected'],
      default: 'Pending',
    },
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    submittedAt: { type: Date, default: Date.now, immutable: true },
    reviewedAt: { type: Date, default: null },
    approvedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    statusUpdatedAt: { type: Date, default: null },
    reviewRemarks: { type: String, default: '', maxlength: 1000 },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

attendanceRegularizationSchema.index({ tenantId: 1, employee: 1, date: -1 });
attendanceRegularizationSchema.index({ tenantId: 1, status: 1, date: -1 });
attendanceRegularizationSchema.index(
  { tenantId: 1, employee: 1, date: 1 },
  { unique: true, partialFilterExpression: { status: 'Pending' } }
);

export default mongoose.model('AttendanceRegularization', attendanceRegularizationSchema);
