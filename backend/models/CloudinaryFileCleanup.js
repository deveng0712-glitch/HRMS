import mongoose from 'mongoose';

const cloudinaryFileCleanupSchema = new mongoose.Schema(
  {
    publicId: { type: String, required: true },
    resourceType: { type: String, enum: ['image', 'raw'], required: true },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    lastError: { type: String, default: 'Cloudinary deletion failed.' },
  },
  { timestamps: true }
);

cloudinaryFileCleanupSchema.index({ resourceType: 1, publicId: 1 }, { unique: true });
cloudinaryFileCleanupSchema.index({ nextAttemptAt: 1 });

export default mongoose.model('CloudinaryFileCleanup', cloudinaryFileCleanupSchema);
