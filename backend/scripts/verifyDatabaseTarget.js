import '../config/loadEnv.js';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { mongoUriEnablesTls, validateMongoDatabaseName } from '../config/environment.js';

const run = async () => {
  if (!process.env.MONGO_URI || !process.env.MONGO_DB_NAME) {
    throw new Error('Set MONGO_URI and MONGO_DB_NAME before verifying the database target.');
  }
  if (process.env.NODE_ENV === 'production' && !mongoUriEnablesTls(process.env.MONGO_URI)) {
    throw new Error('MONGO_URI must enable TLS in production.');
  }

  const expectedDatabaseName = validateMongoDatabaseName(
    process.env.MONGO_URI,
    process.env.MONGO_DB_NAME
  );

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

  if (mongoose.connection.name !== expectedDatabaseName) {
    throw new Error('Connected database does not match MONGO_DB_NAME.');
  }

  const topology = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!topology.setName && topology.msg !== 'isdbgrid') {
    throw new Error('MongoDB must use a replica set or sharded cluster for HRMS transactions.');
  }

  const activeSuperAdmins = await User.countDocuments({ role: 'Super Admin', isActive: true });
  console.log(
    `Read-only database verification succeeded for "${mongoose.connection.name}". `
    + `Active Super Admin accounts: ${activeSuperAdmins}. No records were changed.`
  );
};

try {
  await run();
} catch (error) {
  const message = String(error.message || 'Unknown database verification error')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[REDACTED_MONGODB_URI]');
  console.error(`Database target verification failed: ${message}`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
