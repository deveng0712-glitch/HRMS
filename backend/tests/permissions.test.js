import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { io as createSocket } from 'socket.io-client';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { app, server } from '../server.js';
import AuditLog from '../models/AuditLog.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { generateAccessToken } from '../utils/generateToken.js';

process.env.JWT_SECRET = 'permissions-test-secret';
let memoryServer;
let baseUrl;
let admin;
let manager;
let employee;
let notification;
let socket;

const request = (path, user, options = {}) => fetch(`${baseUrl}${path}`, {
  ...options,
  headers: {
    Authorization: `Bearer ${generateAccessToken(user)}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  },
});

before(async () => {
  memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(memoryServer.getUri());
  admin = await User.create({
    name: 'Permissions Super Admin',
    email: 'permissions-admin@example.test',
    password: 'Admin@123',
    role: 'Super Admin',
    permissionsConfigured: true,
    permissions: [],
  });
  manager = await User.create({
    name: 'Permissions Manager',
    email: 'permissions-manager@example.test',
    password: 'Manager@123',
    role: 'HR Admin',
    permissionsConfigured: true,
    permissions: ['user-rights:view', 'user-rights:edit'],
  });
  employee = await User.create({
    name: 'Permissions Employee',
    email: 'permissions-employee@example.test',
    password: 'Employee@123',
    role: 'Employee',
  });
  notification = await Notification.create({
    user: employee._id,
    title: 'Test notification',
    message: 'Permission test notification',
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  socket?.disconnect();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});

test('permission catalog and user list are accessible to authorized managers', async () => {
  const catalogResponse = await request('/permissions/catalog', manager);
  assert.equal(catalogResponse.status, 200);
  const catalog = (await catalogResponse.json()).data;
  assert.ok(catalog.some(({ key }) => key === 'user-rights'));
  assert.ok(catalog.some(({ key }) => key === 'employee-claims'));

  const usersResponse = await request('/permissions/users', manager);
  assert.equal(usersResponse.status, 200);
  const users = (await usersResponse.json()).data;
  assert.ok(users.some(({ _id }) => String(_id) === String(employee._id)));
});

test('updates enforce exact permissions, protect self-edits, and create audit records', async () => {
  const selfEditResponse = await request(`/permissions/users/${manager._id}`, manager, {
    method: 'PUT',
    body: JSON.stringify({ permissions: ['notifications:view'] }),
  });
  assert.equal(selfEditResponse.status, 403);

  const privilegeEscalationResponse = await request(`/permissions/users/${employee._id}`, manager, {
    method: 'PUT',
    body: JSON.stringify({ permissions: ['notifications:view', 'user-rights:edit'] }),
  });
  assert.equal(privilegeEscalationResponse.status, 403);

  const invalidPermissionResponse = await request(`/permissions/users/${employee._id}`, manager, {
    method: 'PUT',
    body: JSON.stringify({ permissions: ['employees:owner'] }),
  });
  assert.equal(invalidPermissionResponse.status, 400);

  const incompatiblePermissionResponse = await request(`/permissions/users/${employee._id}`, manager, {
    method: 'PUT',
    body: JSON.stringify({ permissions: ['dashboard:view', 'employee-claims:view'] }),
  });
  assert.equal(incompatiblePermissionResponse.status, 400);

  const updateResponse = await request(`/permissions/users/${employee._id}`, manager, {
    method: 'PUT',
    body: JSON.stringify({ permissions: ['notifications:view'] }),
  });
  assert.equal(updateResponse.status, 200);
  const updated = (await updateResponse.json()).data.user;
  assert.equal(updated.permissionsConfigured, true);
  assert.deepEqual(updated.permissions, ['notifications:view']);

  const storedEmployee = await User.findById(employee._id);
  assert.equal(storedEmployee.permissionsConfigured, true);
  const audit = await AuditLog.findOne({ action: 'UPDATE_USER_PERMISSIONS', 'details.targetUserId': employee._id });
  assert.ok(audit);
  assert.deepEqual(audit.details.permissions, ['notifications:view']);
});

test('configured users are denied unauthorized pages and actions with HTTP 403', async () => {
  const allowedRead = await request('/notifications', employee);
  assert.equal(allowedRead.status, 200);

  const deniedWrite = await request(`/notifications/${notification._id}/read`, employee, {
    method: 'PUT',
    body: JSON.stringify({}),
  });
  assert.equal(deniedWrite.status, 403);

  const deniedPage = await request('/permissions/catalog', employee);
  assert.equal(deniedPage.status, 403);

  const actionOnlyUpdate = await request(`/permissions/users/${employee._id}`, manager, {
    method: 'PUT',
    body: JSON.stringify({ permissions: ['notifications:edit'] }),
  });
  assert.equal(actionOnlyUpdate.status, 200);
  const actionWithoutView = await request(`/notifications/${notification._id}/read`, employee, {
    method: 'PUT',
    body: JSON.stringify({}),
  });
  assert.equal(actionWithoutView.status, 403);

  const deniedUnmappedRoute = await request('/not-a-real-api', employee);
  assert.equal(deniedUnmappedRoute.status, 403);
});

test('permission changes notify an active target session and take effect immediately', async () => {
  socket = createSocket(baseUrl.replace(/\/api\/?$/, ''), {
    auth: { token: generateAccessToken(employee) },
  });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });

  const event = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Permission update event timed out.')), 5000);
    socket.once('permissions:updated', (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
  const updateResponse = await request(`/permissions/users/${employee._id}`, manager, {
    method: 'PUT',
    body: JSON.stringify({ permissions: ['notifications:view', 'notifications:edit'] }),
  });
  assert.equal(updateResponse.status, 200);
  const eventPayload = await event;
  assert.equal(eventPayload.userId, String(employee._id));

  const writeResponse = await request(`/notifications/${notification._id}/read`, employee, {
    method: 'PUT',
    body: JSON.stringify({}),
  });
  assert.equal(writeResponse.status, 200);
});

test('Super Admin retains unrestricted access and ordinary managers cannot edit Super Admin permissions', async () => {
  const adminCatalog = await request('/permissions/catalog', admin);
  assert.equal(adminCatalog.status, 200);

  const adminEditResponse = await request(`/permissions/users/${admin._id}`, manager, {
    method: 'PUT',
    body: JSON.stringify({ permissions: [] }),
  });
  assert.equal(adminEditResponse.status, 403);

  const superAdminUpdate = await request(`/permissions/users/${employee._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ permissions: ['employee-claims:view'] }),
  });
  assert.equal(superAdminUpdate.status, 200);
});
