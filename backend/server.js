import './config/loadEnv.js';
import { validateEnvironment } from './config/environment.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import http from 'http';
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';
import connectDB from './config/db.js';
import User from './models/User.js';
import SystemLogConfig from './models/SystemLogConfig.js';
import errorHandler from './middleware/errorHandler.js';
import protect from './middleware/auth.js';
import requireApiPermission from './middleware/requireApiPermission.js';
import {
  flushSystemLogs,
  recordApiRequest,
  recordSystemLog,
  setLogRetentionDays,
} from './services/systemLogger.js';
import { startCloudinaryCleanupWorker } from './services/cloudinaryFileStorage.js';
import authRoutes from './routes/authRoutes.js';
import permissionRoutes from './routes/permissionRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import employeeRoutes from './routes/employeeRoutes.js';
import departmentRoutes from './routes/departmentRoutes.js';
import designationRoutes from './routes/designationRoutes.js';
import attendanceRoutes from './routes/attendanceRoutes.js';
import leaveRoutes from './routes/leaveRoutes.js';
import payrollRoutes from './routes/payrollRoutes.js';
import claimRoutes from './routes/claimRoutes.js';
import recruitmentRoutes from './routes/recruitmentRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import employeePortalRoutes from './routes/employeePortalRoutes.js';
import systemLogRoutes from './routes/systemLogRoutes.js';

const normalizeOrigin = (origin) => {
  try {
    return new URL(origin).origin;
  } catch {
    return origin.replace(/\/+$/, '');
  }
};

const allowedOrigins = [
  ...(process.env.NODE_ENV === 'production' ? [] : [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://192.168.1.82:5173',
  ]),
  ...(process.env.CLIENT_URL
    ? process.env.CLIENT_URL.split(',').map((origin) => normalizeOrigin(origin.trim()))
    : []),
].filter(Boolean);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(normalizeOrigin(origin))) {
        callback(null, true);
        return;
      }
      callback(new Error('Not allowed by CORS'));
    },
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

app.set('io', io);

io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('Authentication required'));
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('tenantId isActive authVersion');
    if (
      !user
      || !user.isActive
      || (decoded.authVersion || 0) !== (user.authVersion || 0)
    ) return next(new Error('Authentication required'));
    socket.data.userId = String(user._id);
    socket.data.tenantId = user.tenantId || 'default';
    next();
  } catch {
    next(new Error('Authentication required'));
  }
});

app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(normalizeOrigin(origin))) {
        callback(null, true);
        return;
      }
      callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use('/api', recordApiRequest);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 1000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests. Please wait before trying again.' },
  })
);

app.get('/api/health', (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({
    success: ready,
    message: ready ? 'HRMS Portal API is healthy' : 'Database connection is unavailable.',
  });
});

app.use('/api/auth', authRoutes);
app.use('/api', protect, requireApiPermission);
app.use('/api/permissions', permissionRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/employee-portal', employeePortalRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/designations', designationRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/leaves', leaveRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/claims', claimRoutes);
app.use('/api/recruitment', recruitmentRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/system-logs', systemLogRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

app.use(errorHandler);

const PORT = process.env.PORT || 5000;

io.on('connection', (socket) => {
  socket.join(`permissions:${socket.data.userId}`);
  socket.join(`leaves:${socket.data.tenantId}`);
  socket.join(`notifications:${socket.data.userId}`);
});

const startServer = async () => {
  try {
    validateEnvironment();
    await connectDB();
    if (process.env.NODE_ENV === 'production') {
      const activeSuperAdmin = await User.exists({ role: 'Super Admin', isActive: true });
      if (!activeSuperAdmin) {
        throw new Error('An active Super Admin is required. Run the database initialization command first.');
      }

      const legacyAdmin = await User.findOne({ email: 'admin@hrmsportal.com' });
      if (legacyAdmin && await legacyAdmin.matchPassword('Admin@123')) {
        throw new Error('The legacy default Super Admin password is active. Change it manually before starting production.');
      }
    }
    startCloudinaryCleanupWorker();
    const retention = await SystemLogConfig.findOne({ key: 'global' }).lean();
    if (retention?.retentionDays) setLogRetentionDays(retention.retentionDays);
    recordSystemLog({
      module: 'Server',
      operation: 'startup',
      message: 'HRMS API started',
      severity: 'INFO',
    });
    server.listen(PORT, () => {
      recordSystemLog({
        module: 'Server',
        operation: 'listen',
        message: 'HRMS API listening',
        severity: 'INFO',
        port: PORT,
      });
    });
  } catch (error) {
    await recordSystemLog({
      level: 'error',
      severity: 'CRITICAL',
      module: 'Server',
      operation: 'startup',
      message: 'HRMS API failed to start',
      errorMessage: error.message,
      stack: error.stack,
    });
    await flushSystemLogs();
    process.exit(1);
  }
};

const gracefulShutdown = (signal) => {
  recordSystemLog({
    module: 'Server',
    operation: 'shutdown',
    message: `Received ${signal}; shutting down gracefully`,
  });
  const timeout = setTimeout(() => {
    recordSystemLog({
      level: 'error',
      severity: 'CRITICAL',
      module: 'Server',
      operation: 'shutdown',
      message: 'Graceful shutdown timed out',
    });
    process.exit(1);
  }, 10000);
  timeout.unref();
  io.close(async () => {
    try {
      await mongoose.disconnect();
      await flushSystemLogs();
      clearTimeout(timeout);
      process.exitCode = 0;
    } catch (error) {
      recordSystemLog({
        level: 'error',
        severity: 'ERROR',
        module: 'Server',
        operation: 'shutdown',
        message: 'Failed during graceful shutdown',
        errorMessage: error.message,
      });
      process.exitCode = 1;
    }
  });
};

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
}

export { app, server };

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  startServer();
}
