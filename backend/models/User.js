import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { createISTTimestampedSchema } from '../utils/timezone.js';

const userSchema = createISTTimestampedSchema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    phone: { type: String, default: '' },
    role: {
      type: String,
      enum: ['Super Admin', 'HR Admin', 'HR Executive', 'Department Head', 'Manager', 'Employee', 'Accountant'],
      default: 'Employee',
    },
    permissions: { type: [String], default: [] },
    permissionsConfigured: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: false },
    authVersion: { type: Number, default: 0 },
    refreshToken: { type: String, default: '' },
    lastLogin: { type: Date, default: null },
    tenantId: { type: String, default: 'default' },
  },
  { timestamps: true }
);

userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.matchPassword = async function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

userSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.authVersion;
  delete obj.refreshToken;
  return obj;
};

export default mongoose.model('User', userSchema);
