import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const companySchema = createISTTimestampedSchema(
  {
    name: { type: String, required: true },
    legalName: { type: String, default: '' },
    logoUrl: { type: String, default: '' },
    address: { type: String, default: '' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    website: { type: String, default: '' },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

export default mongoose.model('Company', companySchema);
