import mongoose from 'mongoose';
import Employee from '../models/Employee.js';
import { recordSystemLog } from '../services/systemLogger.js';

const ensureEmployeeIndexes = async () => {
  const collections = mongoose.connection.db.listCollections(
    { name: Employee.collection.name },
    { nameOnly: true }
  );

  if (await collections.hasNext()) {
    const indexes = await Employee.collection.indexes();
    const userIndex = indexes.find(
      ({ key }) => key.user === 1 && Object.keys(key).length === 1
    );

    if (
      userIndex
      && (
        !userIndex.unique
        || userIndex.partialFilterExpression?.user?.$type !== 'objectId'
      )
    ) {
      await Employee.collection.dropIndex(userIndex.name);
    }
  }

  await Employee.createIndexes();
};

const connectDB = async () => {
  try {
    const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hrms_portal?replicaSet=rs0';
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 5000,
    });
    if (process.env.MONGO_DB_NAME && mongoose.connection.name !== process.env.MONGO_DB_NAME) {
      const error = new Error('Connected MongoDB database does not match MONGO_DB_NAME.');
      error.code = 'MONGO_DATABASE_NAME_MISMATCH';
      throw error;
    }
    const topology = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!topology.setName && topology.msg !== 'isdbgrid') {
      const error = new Error(
        'MongoDB is running as a standalone server. Configure and initiate a replica set (for example, rs0) before starting HRMS.'
      );
      error.code = 'MONGO_REPLICA_SET_REQUIRED';
      throw error;
    }
    recordSystemLog({
      module: 'Database',
      operation: 'connection',
      message: 'Persistent MongoDB connection established',
    });
    await ensureEmployeeIndexes();
  } catch (error) {
    if (error.code === 'MONGO_REPLICA_SET_REQUIRED') {
      await mongoose.disconnect();
      await recordSystemLog({
        level: 'error',
        severity: 'CRITICAL',
        module: 'Database',
        operation: 'replica set validation',
        message: 'MongoDB does not support required transactions',
        errorMessage: error.message,
        errorCode: error.code,
      });
      throw error;
    }
    await mongoose.disconnect();
    await recordSystemLog({
      level: 'error',
      severity: 'CRITICAL',
      module: 'Database',
      operation: 'database connection',
      message: 'Persistent MongoDB connection failed',
      errorMessage: error.message,
      errorCode: error.code,
    });
    throw new Error(`Could not connect to the configured MongoDB database: ${error.message}`);
  }
};

export default connectDB;

