import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import SystemLogConfig from '../models/SystemLogConfig.js';
import User from '../models/User.js';
import { generateAccessToken } from '../utils/generateToken.js';

const testLogDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'hrms-system-logs-test-'));
process.env.LOG_DIR = testLogDirectory;
process.env.JWT_SECRET = 'system-logs-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'system-logs-test-refresh-secret';
process.env.NODE_ENV = 'test';

const [{ server }, { flushSystemLogs, recordSystemLog, sanitizeApiEndpoint, setLogRetentionDays }] =
  await Promise.all([
    import('../server.js'),
    import('../services/systemLogger.js'),
  ]);

let memoryServer;
let baseUrl;
let superAdmin;
let tenantManager;
let unconfiguredManager;

const request = (path, options = {}) => fetch(`${baseUrl}${path}`, {
  method: options.method || 'GET',
  headers: {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    Authorization: `Bearer ${generateAccessToken(options.user || superAdmin)}`,
  },
  ...(options.body ? { body: JSON.stringify(options.body) } : {}),
});

before(async () => {
  memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(memoryServer.getUri());
  superAdmin = await User.create({
    name: 'Logs Super Admin',
    email: 'logs-super-admin@example.test',
    password: 'LogsSuperAdmin@123',
    role: 'Super Admin',
  });
  tenantManager = await User.create({
    name: 'Logs Tenant Manager',
    email: 'logs-manager@example.test',
    password: 'LogsManager@123',
    role: 'HR Admin',
    tenantId: 'tenant-a',
    permissionsConfigured: true,
    permissions: ['system-logs:view', 'system-logs:manage'],
  });
  unconfiguredManager = await User.create({
    name: 'Unconfigured Manager',
    email: 'unconfigured-manager@example.test',
    password: 'UnconfiguredManager@123',
    role: 'Manager',
    permissions: [],
    permissionsConfigured: false,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  await recordSystemLog({
    module: 'Audit',
    operation: 'scope check',
    message: 'SYSTEM-LOG-TENANT-CHECK',
    tenantId: 'tenant-a',
    errorMessage: 'Contact private.person@example.test at 9876543210; password=unsafe',
  });
  await recordSystemLog({
    module: 'Audit',
    operation: 'scope check',
    message: 'SYSTEM-LOG-TENANT-CHECK',
    tenantId: 'tenant-b',
  });
});

after(async () => {
  setLogRetentionDays(30);
  await SystemLogConfig.deleteMany({});
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
  await flushSystemLogs();
  fs.rmSync(testLogDirectory, { recursive: true, force: true });
});

test('system logs support tenant-scoped filters and redact sensitive fields', async () => {
  assert.equal(
    sanitizeApiEndpoint('/api/employees/0123456789abcdef01234567?access_token=secret'),
    '/api/employees/:id'
  );
  const tenantResponse = await request('/system-logs?search=SYSTEM-LOG-TENANT-CHECK', { user: tenantManager });
  assert.equal(tenantResponse.status, 200);
  const tenantData = (await tenantResponse.json()).data;
  assert.equal(tenantData.total, 1);
  assert.equal(tenantData.logs[0].tenantId, 'tenant-a');
  assert.equal(tenantData.logs[0].errorMessage.includes('private.person@example.test'), false);
  assert.equal(tenantData.logs[0].errorMessage.includes('9876543210'), false);
  assert.match(tenantData.logs[0].errorMessage, /password=\[REDACTED\]/);
  assert.match(tenantData.logs[0].timestampIST, /^\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2} (AM|PM)$/);

  const adminResponse = await request('/system-logs?search=SYSTEM-LOG-TENANT-CHECK');
  assert.equal(adminResponse.status, 200);
  assert.equal((await adminResponse.json()).data.total, 2);

  const invalidDateResponse = await request('/system-logs?from=not-a-date');
  assert.equal(invalidDateResponse.status, 400);
});

test('system log exports and retention settings require their separate permissions', async () => {
  const deniedExport = await request('/system-logs/export?search=SYSTEM-LOG-TENANT-CHECK', { user: tenantManager });
  assert.equal(deniedExport.status, 403);

  const retentionResponse = await request('/system-logs/retention', { user: tenantManager });
  assert.equal(retentionResponse.status, 200);
  const saveResponse = await request('/system-logs/retention', {
    method: 'PUT',
    user: tenantManager,
    body: { retentionDays: 7 },
  });
  assert.equal(saveResponse.status, 200);
  assert.equal((await SystemLogConfig.findOne({ key: 'global' })).retentionDays, 7);

  const invalidRetentionResponse = await request('/system-logs/retention', {
    method: 'PUT',
    user: tenantManager,
    body: { retentionDays: 0 },
  });
  assert.equal(invalidRetentionResponse.status, 400);
});

test('users without configured page permissions cannot use protected APIs', async () => {
  const response = await request('/employees', { user: unconfiguredManager });
  assert.equal(response.status, 403);
});
