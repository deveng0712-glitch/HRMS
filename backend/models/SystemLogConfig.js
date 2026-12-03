import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const systemLogConfigSchema = createISTTimestampedSchema(
  {
    key: { type: String, default: 'global', unique: true },
    retentionDays: { type: Number, required: true, min: 1, max: 3650, default: 30 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export default mongoose.model('SystemLogConfig', systemLogConfigSchema);
