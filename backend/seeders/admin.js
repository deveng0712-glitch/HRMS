import '../config/loadEnv.js';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import { mongoUriEnablesTls, validateMongoDatabaseName } from '../config/environment.js';
import { seedDefaultData, validateBootstrapAdminConfiguration } from './defaultData.js';

const run = async () => {
  if (!['development', 'test', 'production'].includes(process.env.NODE_ENV)) {
    throw new Error('NODE_ENV must be explicitly set to development, test, or production.');
  }
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI must be explicitly configured before database initialization.');
  }
  if (!process.env.MONGO_DB_NAME) {
    throw new Error('MONGO_DB_NAME must match the database name in MONGO_URI.');
  }
  validateMongoDatabaseName(process.env.MONGO_URI, process.env.MONGO_DB_NAME);
  if (process.env.NODE_ENV === 'production' && !mongoUriEnablesTls(process.env.MONGO_URI)) {
    throw new Error('MONGO_URI must enable TLS in production.');
  }

  validateBootstrapAdminConfiguration();
  await connectDB();
  const { adminCreated } = await seedDefaultData();
  const adminStatus = adminCreated ? 'Bootstrap Super Admin created.' : 'Existing Super Admin retained.';
  console.log(`Database initialization completed for "${mongoose.connection.name}". ${adminStatus} Existing records were preserved.`);
};

try {
  await run();
} catch (error) {
  const message = String(error.message || 'Unknown initialization error')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[REDACTED_MONGODB_URI]');
  console.error(`Database initialization failed: ${message}`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
