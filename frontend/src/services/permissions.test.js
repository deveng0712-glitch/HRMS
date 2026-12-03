import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getInitialPermissions, hasPermission } from './permissions.js';

const catalog = [
  { key: 'employees', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'notifications', actions: ['view', 'edit'] },
  { key: 'employee-claims', actions: ['view', 'create', 'edit', 'delete', 'download', 'export'] },
];

test('configured permissions require an exact page and action match', () => {
  const user = { role: 'HR Admin', permissionsConfigured: true, permissions: ['employees:view'] };
  assert.equal(hasPermission(user, 'employees', 'view'), true);
  assert.equal(hasPermission(user, 'employees', 'delete'), false);
  assert.equal(hasPermission(user, 'notifications', 'view'), false);
});

test('legacy permissions remain effective until a matrix is explicitly configured', () => {
  const legacyAdmin = { role: 'HR Admin', permissions: ['view', 'add'] };
  assert.equal(hasPermission(legacyAdmin, 'employees', 'view'), true);
  assert.equal(hasPermission(legacyAdmin, 'employees', 'create'), true);
  assert.equal(hasPermission(legacyAdmin, 'employees', 'delete'), false);

  const employee = { role: 'Employee', permissions: [] };
  assert.equal(hasPermission(employee, 'employee-claims', 'create'), true);
  assert.equal(hasPermission(employee, 'employees', 'view'), false);
});

test('initial matrix expands legacy access to valid action keys only', () => {
  const permissions = getInitialPermissions(
    { role: 'Employee', permissions: ['view', 'unknown:action'] },
    catalog
  );
  assert.ok(permissions.includes('employee-claims:create'));
  assert.ok(permissions.includes('notifications:view'));
  assert.equal(permissions.includes('unknown:action'), false);
  assert.ok(permissions.every((permission) => catalog.some(({ key, actions }) => (
    actions.some((action) => permission === `${key}:${action}`)
  ))));
});

test('Super Admin has unrestricted page and action access', () => {
  const superAdmin = { role: 'Super Admin', permissionsConfigured: true, permissions: [] };
  assert.equal(hasPermission(superAdmin, 'user-rights', 'edit'), true);
  assert.equal(
    getInitialPermissions(superAdmin, catalog).length,
    catalog.reduce((count, page) => count + page.actions.length, 0)
  );
});
