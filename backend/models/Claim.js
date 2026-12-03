import mongoose from 'mongoose';
import { createISTTimestampedSchema, formatISTDateTime } from '../utils/timezone.js';

const claimHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    remarks: { type: String, default: '' },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);
claimHistorySchema.virtual('changedAtIST').get(function getFormattedChangedAt() {
  return this.changedAt ? formatISTDateTime(this.changedAt) : null;
});
claimHistorySchema.set('toJSON', { virtuals: true });
claimHistorySchema.set('toObject', { virtuals: true });

const claimSchema = createISTTimestampedSchema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    policy: { type: mongoose.Schema.Types.ObjectId, ref: 'ClaimPolicy', required: true },
    categoryName: { type: String, required: true },
    expenseDate: { type: Date, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    approvedAmount: { type: Number, default: 0, min: 0 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    receipt: {
      fileName: { type: String, default: '' },
      contentType: { type: String, default: '' },
      size: { type: Number, default: 0 },
      url: { type: String, default: '' },
      publicId: { type: String, default: '' },
      resourceType: { type: String, enum: ['image', 'raw', ''], default: '' },
      uploadedAt: { type: Date, default: null },
    },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Partially Approved', 'Rejected', 'Cancelled', 'Paid'],
      default: 'Pending',
    },
    remarks: { type: String, trim: true, maxlength: 1000, default: '' },
    submittedAt: { type: Date, default: Date.now, immutable: true },
    approvedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    statusUpdatedAt: { type: Date, default: null },
    paymentDate: { type: Date, default: null },
    paymentMode: { type: String, trim: true, default: '' },
    paymentReference: { type: String, trim: true, default: '' },
    payroll: { type: mongoose.Schema.Types.ObjectId, ref: 'Payroll', default: null },
    history: { type: [claimHistorySchema], default: [] },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

claimSchema.index({ tenantId: 1, employee: 1, expenseDate: -1 });
claimSchema.index({ tenantId: 1, status: 1, createdAt: -1 });

export default mongoose.model('Claim', claimSchema);
