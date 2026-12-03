import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const branchSchema = createISTTimestampedSchema(
  {
    name: { type: String, required: true },
    code: { type: String, required: true },
    address: { type: String, default: '' },
    city: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

export default mongoose.model('Branch', branchSchema);
