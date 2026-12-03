import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const designationSchema = createISTTimestampedSchema(
  {
    title: { type: String, required: true, trim: true },
    level: { type: Number, required: true, min: 1 },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    description: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

export default mongoose.model('Designation', designationSchema);
