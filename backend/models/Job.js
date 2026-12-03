import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const jobSchema = createISTTimestampedSchema(
  {
    title: { type: String, required: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
    location: { type: String, default: '' },
    employmentType: { type: String, default: 'Full-time' },
    openingCount: { type: Number, default: 1 },
    status: { type: String, enum: ['Open', 'Closed', 'Draft'], default: 'Open' },
    description: { type: String, default: '' },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

export default mongoose.model('Job', jobSchema);
