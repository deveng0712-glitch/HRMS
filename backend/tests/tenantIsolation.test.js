import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { server } from '../server.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import Employee from '../models/Employee.js';
import SystemSetting from '../models/SystemSetting.js';
import User from '../models/User.js';
import { generateAccessToken } from '../utils/generateToken.js';

process.env.JWT_SECRET = 'tenant-isolation-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'tenant-isolation-test-refresh-secret';
process.env.NODE_ENV = 'test';

let memoryServer;
let baseUrl;
let tenantAdmin;
let tenantBAdmin;
let tenantAEmployee;
let tenantBEmployee;
let departmentA;
let designationA;

const request = (path, method = 'GET', body, user = tenantAdmin) => fetch(`${baseUrl}${path}`, {
  method,
  headers: {
    Authorization: `Bearer ${generateAccessToken(user)}`,
    ...(body ? { 'Content-Type': 'application/json' } : {}),
  },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

before(async () => {
  memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(memoryServer.getUri());
  tenantAdmin = await User.create({
    name: 'Tenant A Admin',
    email: 'tenant-a-admin@example.test',
    password: 'TenantAdmin@123',
    role: 'Super Admin',
    tenantId: 'tenant-a',
  });
  tenantBAdmin = await User.create({
    name: 'Tenant B Admin',
    email: 'tenant-b-admin@example.test',
    password: 'TenantAdmin@123',
    role: 'Super Admin',
    tenantId: 'tenant-b',
  });
  departmentA = await Department.create({
    name: 'Tenant A Department',
    code: 'TA',
    tenantId: 'tenant-a',
  });
  const departmentB = await Department.create({
    name: 'Tenant B Department',
    code: 'TB',
    tenantId: 'tenant-b',
  });
  designationA = await Designation.create({
    title: 'Tenant A Designation',
    level: 1,
    department: departmentA._id,
    tenantId: 'tenant-a',
  });
  const designationB = await Designation.create({
    title: 'Tenant B Designation',
    level: 1,
    department: departmentB._id,
    tenantId: 'tenant-b',
  });

  const employeeValues = {
    phone: '9876500000',
    joiningDate: new Date('2024-01-01T00:00:00.000Z'),
    employmentStatus: 'Active',
  };
  tenantAEmployee = await Employee.create({
    ...employeeValues,
    employeeCode: 'TENANT-A-001',
    fullName: 'Tenant A Employee',
    email: 'tenant-a-employee@example.test',
    phone: '9876500101',
    department: departmentA._id,
    designation: designationA._id,
    tenantId: 'tenant-a',
  });
  tenantBEmployee = await Employee.create({
    ...employeeValues,
    employeeCode: 'TENANT-B-001',
    fullName: 'Tenant B Employee',
    email: 'tenant-b-employee@example.test',
    phone: '9876500102',
    department: departmentB._id,
    designation: designationB._id,
    tenantId: 'tenant-b',
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});

test('employee APIs scope reads, writes, deletes, and creation to the authenticated tenant', async () => {
  const listResponse = await request('/employees');
  assert.equal(listResponse.status, 200);
  const listedEmployees = (await listResponse.json()).data;
  assert.deepEqual(listedEmployees.map((employee) => employee._id), [String(tenantAEmployee._id)]);
  const regexSearchResponse = await request('/employees?search=.*');
  assert.equal(regexSearchResponse.status, 200);
  assert.deepEqual((await regexSearchResponse.json()).data, []);
  assert.equal((await request('/employees?search=a&search=b')).status, 400);

  assert.equal((await request(`/employees/${tenantBEmployee._id}`)).status, 404);
  assert.equal((await request(`/employees/${tenantBEmployee._id}`, 'PUT', {
    fullName: 'Unauthorized Update',
  })).status, 404);
  assert.equal((await request(`/employees/${tenantBEmployee._id}`, 'DELETE')).status, 404);
  assert.equal((await Employee.findById(tenantBEmployee._id)).fullName, 'Tenant B Employee');

  const createResponse = await request('/employees', 'POST', {
    employeeCode: 'TENANT-A-NEW',
    fullName: 'New Tenant A Employee',
    email: 'tenant-a-new@example.test',
    phone: '9876500103',
    department: String(departmentA._id),
    designation: String(designationA._id),
    joiningDate: '2024-01-01',
    tenantId: 'tenant-b',
  });
  assert.equal(createResponse.status, 201);
  const createdEmployee = (await createResponse.json()).data;
  assert.equal(createdEmployee.tenantId, 'tenant-a');
  assert.equal((await Employee.findById(createdEmployee._id)).tenantId, 'tenant-a');
});

test('dashboard aggregates and recent records stay within the authenticated tenant', async () => {
  const response = await request('/dashboard/summary');
  assert.equal(response.status, 200);
  const { stats, recent } = (await response.json()).data;
  assert.equal(stats.totalEmployees, 2);
  assert.equal(stats.activeEmployees, 2);
  assert.ok(recent.employees.every((employee) => employee.tenantId === 'tenant-a'));
});

test('settings keys remain tenant-scoped without changing existing records', async () => {
  await SystemSetting.create({
    key: 'sharedSetting',
    value: 'existing-tenant-a-value',
    tenantId: 'tenant-a',
  });
  const tenantAResponse = await request('/settings', 'PUT', { sharedSetting: 'tenant-a-value' });
  assert.equal(tenantAResponse.status, 200);
  const tenantBResponse = await request('/settings', 'PUT', { sharedSetting: 'tenant-b-value' }, tenantBAdmin);
  assert.equal(tenantBResponse.status, 200);

  const tenantASettings = await request('/settings');
  const tenantBSettings = await request('/settings', 'GET', undefined, tenantBAdmin);
  assert.equal((await tenantASettings.json()).data.find((item) => item.key === 'sharedSetting').value, 'tenant-a-value');
  assert.equal((await tenantBSettings.json()).data.find((item) => item.key === 'sharedSetting').value, 'tenant-b-value');
  assert.equal(await SystemSetting.countDocuments({ key: 'sharedSetting', tenantId: 'tenant-a' }), 1);
  assert.equal(await SystemSetting.countDocuments({ key: 'tenant-b:sharedSetting', tenantId: 'tenant-b' }), 1);
});
