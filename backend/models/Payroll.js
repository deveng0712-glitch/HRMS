import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const attendanceSummarySchema = new mongoose.Schema(
  {
    presentDays: { type: Number, default: 0 },
    absentDays: { type: Number, default: 0 },
    paidLeaves: { type: Number, default: 0 },
    unpaidLeaves: { type: Number, default: 0 },
    holidays: { type: Number, default: 0 },
    weeklyOffs: { type: Number, default: 0 },
    eligibleDays: { type: Number, default: 0 },
    payableDays: { type: Number, default: 0 },
    adjustmentFactor: { type: Number, default: 0 },
  },
  { _id: false }
);

const salaryBasisSchema = new mongoose.Schema(
  {
    basicSalary: { type: Number, default: 0 },
    hra: { type: Number, default: 0 },
    allowances: { type: Number, default: 0 },
    bonuses: { type: Number, default: 0 },
    deductions: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
  },
  { _id: false }
);

const payrollSchema = createISTTimestampedSchema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    month: { type: String, required: true },
    year: { type: Number, required: true },
    basicSalary: { type: Number, default: 0 },
    hra: { type: Number, default: 0 },
    allowances: { type: Number, default: 0 },
    bonuses: { type: Number, default: 0 },
    deductions: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    reimbursements: { type: Number, default: 0, min: 0 },
    claimIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Claim' }],
    netSalary: { type: Number, default: 0 },
    attendanceSummary: { type: attendanceSummarySchema, default: null },
    salaryBasis: { type: salaryBasisSchema, default: null },
    approvedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    statusUpdatedAt: { type: Date, default: null },
    paymentDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ['Draft', 'Processed', 'Approved', 'Paid'],
      default: 'Draft',
    },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

payrollSchema.index({ employee: 1, month: 1, year: 1 }, { unique: true });

export default mongoose.model('Payroll', payrollSchema);
