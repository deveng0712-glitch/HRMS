import mongoose from 'mongoose';
import { createISTTimestampedSchema, formatISTDateTime } from '../utils/timezone.js';

const policyHistorySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changedAt: { type: Date, default: Date.now },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { _id: false }
);
policyHistorySchema.virtual('changedAtIST').get(function getFormattedChangedAt() {
  return this.changedAt ? formatISTDateTime(this.changedAt) : null;
});
policyHistorySchema.set('toJSON', { virtuals: true });
policyHistorySchema.set('toObject', { virtuals: true });

const claimPolicySchema = createISTTimestampedSchema(
  {
    categoryName: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    maxAmount: { type: Number, required: true, min: 0.01 },
    frequency: {
      type: String,
      enum: ['Per Claim', 'Monthly', 'Quarterly', 'Yearly'],
      required: true,
    },
    assignmentType: {
      type: String,
      enum: ['All', 'Employee', 'Department', 'Designation'],
      default: 'All',
    },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, default: null },
    isActive: { type: Boolean, default: true },
    history: { type: [policyHistorySchema], default: [] },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

claimPolicySchema.index({ tenantId: 1, categoryName: 1, isActive: 1 });
claimPolicySchema.index({ tenantId: 1, assignmentType: 1, assignedTo: 1 });

export default mongoose.model('ClaimPolicy', claimPolicySchema);
