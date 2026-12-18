import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const attendanceLocationSchema = new mongoose.Schema({
  latitude: { type: Number, required: true },
  longitude: { type: Number, required: true },
  accuracy: { type: Number, default: null },
  area: { type: String, default: '' },
  district: { type: String, default: '' },
  city: { type: String, default: '' },
  state: { type: String, default: '' },
  country: { type: String, default: '' },
  pinCode: { type: String, default: '' },
  addressUnavailable: { type: Boolean, default: false },
  capturedAt: { type: Date, default: null },
}, { _id: false });

const attendanceSchema = createISTTimestampedSchema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    date: { type: Date, required: true },
    checkIn: { type: Date, default: null },
    checkOut: { type: Date, default: null },
    checkInLocation: { type: attendanceLocationSchema, default: null },
    checkOutLocation: { type: attendanceLocationSchema, default: null },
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
