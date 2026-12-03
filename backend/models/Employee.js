import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const employeeFileSchema = new mongoose.Schema({
  fileName: { type: String, required: true },
  contentType: { type: String, required: true },
  size: { type: Number, required: true },
  url: { type: String, required: true },
  publicId: { type: String, required: true },
  resourceType: { type: String, enum: ['image', 'raw'], required: true },
  uploadedAt: { type: Date, required: true },
});

const employeeSchema = createISTTimestampedSchema(
  {
    employeeCode: { type: String, required: true, unique: true, trim: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    phone: { type: String, required: true, minlength: 10, maxlength: 10, trim: true, unique: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    designation: { type: mongoose.Schema.Types.ObjectId, ref: 'Designation', required: true },
    reportingManager: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    joiningDate: { type: Date, required: true },
    employmentType: {
      type: String,
      enum: ['Full-time', 'Part-time', 'Contract', 'Intern'],
      default: 'Full-time',
    },
    employmentStatus: {
      type: String,
      enum: ['Active', 'Inactive', 'On Leave', 'Terminated'],
      default: 'Active',
    },
    gender: { type: String, enum: ['Male', 'Female', 'Other'], default: 'Male' },
    maritalStatus: { type: String, enum: ['Single', 'Married', 'Divorced'], default: 'Single' },
    address: { type: String, default: '' },
    emergencyContact: { type: String, default: '' },
    bankDetails: {
      bankName: { type: String, default: '' },
      accountNumber: { type: String, default: '' },
      ifscCode: { type: String, default: '' },
    },
    photoUrl: { type: String, default: '', select: false },
    documents: { type: [String], default: [], select: false },
    profilePhoto: { type: employeeFileSchema, default: null },
    fileDocuments: { type: [employeeFileSchema], default: [] },
    isDeleted: { type: Boolean, default: false },
    leaveRequestVersion: { type: Number, default: 0, select: false },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true, autoIndex: false }
);

employeeSchema.index(
  { user: 1 },
  {
    unique: true,
    partialFilterExpression: { user: { $type: 'objectId' } },
    name: 'user_1',
  }
);
employeeSchema.index({ employeeCode: 1, tenantId: 1 }, { unique: true });

export default mongoose.model('Employee', employeeSchema);
