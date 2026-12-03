import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const attendanceSchema = createISTTimestampedSchema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    date: { type: Date, required: true },
    checkIn: { type: Date, default: null },
    checkOut: { type: Date, default: null },
    status: {
      type: String,
      enum: ['Present', 'Absent', 'Late', 'Half-day', 'Leave', 'Holiday'],
      default: 'Present',
    },
    workingHours: { type: Number, default: 0 },
    notes: { type: String, default: '' },
    regularizationRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AttendanceRegularization',
      default: null,
    },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

attendanceSchema.index({ employee: 1, date: 1 }, { unique: true });

export default mongoose.model('Attendance', attendanceSchema);
