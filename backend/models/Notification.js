import mongoose from 'mongoose';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const notificationSchema = createISTTimestampedSchema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    type: { type: String, enum: ['info', 'success', 'warning', 'error'], default: 'info' },
    isRead: { type: Boolean, default: false },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

export default mongoose.model('Notification', notificationSchema);
