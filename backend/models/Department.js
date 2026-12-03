import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const departmentSchema = createISTTimestampedSchema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true },
    head: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    description: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

export default mongoose.model('Department', departmentSchema);
