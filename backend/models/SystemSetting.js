import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const systemSettingSchema = createISTTimestampedSchema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: mongoose.Schema.Types.Mixed, required: true },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

export default mongoose.model('SystemSetting', systemSettingSchema);
