import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const auditLogSchema = createISTTimestampedSchema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    action: { type: String, required: true },
    entity: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

export default mongoose.model('AuditLog', auditLogSchema);
