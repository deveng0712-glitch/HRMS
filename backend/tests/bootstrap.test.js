import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import connectDB from '../config/db.js';
import Attendance from '../models/Attendance.js';
import Company from '../models/Company.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import Employee from '../models/Employee.js';
import LeaveApplication from '../models/LeaveApplication.js';
import LeaveType from '../models/LeaveType.js';
import Payroll from '../models/Payroll.js';
import SystemLogConfig from '../models/SystemLogConfig.js';
import SystemSetting from '../models/SystemSetting.js';
import User from '../models/User.js';
import { seedDefaultData } from '../seeders/defaultData.js';

const clientOrigin = 'https://hrms-rishbh1.vercel.app';
const adminEmail = 'bootstrap-admin@example.test';
const adminPassword = 'SeedAdminTest@123456';
const differentAdminPassword = 'A_Different_Test_Password_123!';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'bootstrap-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'bootstrap-test-refresh-secret';
process.env.BOOTSTRAP_ADMIN_EMAIL = adminEmail;
process.env.BOOTSTRAP_ADMIN_PASSWORD = adminPassword;
process.env.BOOTSTRAP_ADMIN_NAME = 'Bootstrap Test Admin';
process.env.BOOTSTRAP_ADMIN_TENANT_ID = 'default';
process.env.LOG_RETENTION_DAYS = '14';
process.env.CLIENT_URL = `${clientOrigin}/`;

const { app, server } = await import('../server.js');
let memoryServer;
let baseUrl;

before(async () => {
  memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGO_URI = memoryServer.getUri('hrms_bootstrap_test');
  process.env.MONGO_DB_NAME = 'wrong_database_name';
  await assert.rejects(connectDB, /does not match MONGO_DB_NAME/);

  process.env.MONGO_DB_NAME = 'hrms_bootstrap_test';
  await connectDB();
  await seedDefaultData();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server.listening) await new Promise((resolve) => app.get('io').close(resolve));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});

test('database initialization is idempotent and preserves existing records', async () => {
  const department = await Department.findOne({ code: 'HR' });
  department.description = 'Custom organization description';
  await department.save();

  process.env.BOOTSTRAP_ADMIN_PASSWORD = differentAdminPassword;
  await seedDefaultData();
  delete process.env.BOOTSTRAP_ADMIN_EMAIL;
  delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
  await seedDefaultData();

  const admin = await User.findOne({ email: adminEmail });
  assert.equal(await User.countDocuments(), 1);
  assert.equal(admin.role, 'Super Admin');
  assert.equal(admin.permissionsConfigured, true);
  assert.deepEqual(admin.permissions, []);
  assert.notEqual(admin.password, adminPassword);
  assert.equal(await admin.matchPassword(adminPassword), true);
  assert.equal(await admin.matchPassword(differentAdminPassword), false);

  assert.equal((await Department.findOne({ code: 'HR' })).description, 'Custom organization description');
  assert.equal(await Department.countDocuments(), 6);
  assert.equal(await Designation.countDocuments(), 12);
  assert.equal(await LeaveType.countDocuments(), 5);
  assert.equal(await Company.countDocuments(), 1);
  assert.equal((await SystemLogConfig.findOne({ key: 'global' })).retentionDays, 14);
  assert.equal(await SystemSetting.countDocuments(), 0);

  assert.equal(await Employee.countDocuments(), 0);
  assert.equal(await Attendance.countDocuments(), 0);
  assert.equal(await LeaveApplication.countDocuments(), 0);
  assert.equal(await Payroll.countDocuments(), 0);
});

test('CORS, Super Admin login, authenticated API, and permission catalog work', async () => {
  const preflight = await fetch(`${baseUrl}/auth/login`, {
    method: 'OPTIONS',
    headers: {
      Origin: clientOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), clientOrigin);
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');

  const rejectedOrigin = await fetch(`${baseUrl}/auth/login`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://unauthorized.example.test',
      'Access-Control-Request-Method': 'POST',
    },
  });
  assert.equal(rejectedOrigin.headers.get('access-control-allow-origin'), null);

  const loginResponse = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { Origin: clientOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(loginResponse.status, 200);
  assert.equal(loginResponse.headers.get('access-control-allow-origin'), clientOrigin);
  const login = await loginResponse.json();
  assert.equal(login.data.user.role, 'Super Admin');

  const meResponse = await fetch(`${baseUrl}/auth/me`, {
    headers: {
      Origin: clientOrigin,
      Authorization: `Bearer ${login.data.accessToken}`,
    },
  });
  assert.equal(meResponse.status, 200);
  assert.equal((await meResponse.json()).data.email, adminEmail);

  const catalogResponse = await fetch(`${baseUrl}/permissions/catalog`, {
    headers: {
      Origin: clientOrigin,
      Authorization: `Bearer ${login.data.accessToken}`,
    },
  });
  assert.equal(catalogResponse.status, 200);
  const catalog = (await catalogResponse.json()).data;
  assert.ok(catalog.some(({ key }) => key === 'dashboard'));
  assert.ok(catalog.some(({ key }) => key === 'employee-claims'));
});
