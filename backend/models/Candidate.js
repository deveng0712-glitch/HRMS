import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const candidateSchema = createISTTimestampedSchema(
  {
    fullName: { type: String, required: true },
    email: { type: String, required: true },
    phone: { type: String, default: '' },
    position: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', required: true },
    resumeUrl: { type: String, default: '' },
    stage: { type: String, enum: ['Applied', 'Screening', 'Interview', 'Offer', 'Rejected'], default: 'Applied' },
    status: { type: String, enum: ['Active', 'Rejected', 'Hired'], default: 'Active' },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

export default mongoose.model('Candidate', candidateSchema);
