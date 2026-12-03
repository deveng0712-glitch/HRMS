import '../config/loadEnv.js';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Department from '../models/Department.js';
import Company from '../models/Company.js';
import { flushSystemLogs, recordSystemLog } from '../services/systemLogger.js';

const seedAdmin = async () => {
  try {
    await connectDB();

    if (!(await Department.findOne({ name: 'Human Resources' }))) {
      await Department.create({
        name: 'Human Resources',
        code: 'HR',
        description: 'Core people operations team',
      });
    }

    if (!(await Company.findOne({ name: 'HRMS Portal' }))) {
      await Company.create({
        name: 'HRMS Portal',
        legalName: 'HRMS Portal Pvt. Ltd.',
        phone: '+91-0000000000',
        email: 'hr@company.com',
        website: 'https://example.com',
      });
    }

    await recordSystemLog({
      module: 'Database',
      operation: 'seed',
      message: 'Seed data completed',
    });
  } catch (error) {
    await recordSystemLog({
      level: 'error',
      severity: 'ERROR',
      module: 'Database',
      operation: 'seed',
      message: 'Seed operation failed',
      errorMessage: error.message,
      stack: error.stack,
    });
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
    await flushSystemLogs();
  }
};

seedAdmin();
