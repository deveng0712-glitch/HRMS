export const PERMISSION_ACTIONS = Object.freeze([
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'reject',
  'download',
  'export',
  'manage',
]);

export const hasPermission = (user, key, action) => {
  if (!user) return false;
  if (user.role === 'Super Admin') return true;

  const permissions = user.permissions || [];
  if (user.permissionsConfigured === true) {
    return permissions.includes(`${key}:${action}`);
  }

  if (user.role === 'Employee' && (
    key.startsWith('employee-') || key === 'notifications' || key === 'profile'
  )) {
    return true;
  }

  const legacyActions = action === 'create' ? ['create', 'add'] : [action];
  return permissions.includes('manage')
    || permissions.includes(`${key}:manage`)
    || permissions.includes(`${key}:${action}`)
    || legacyActions.some((legacyAction) => permissions.includes(legacyAction))
    || (action === 'view' && permissions.includes('view'));
};

export const hasAnyPermission = (user, permissions) => (
  permissions.some((permission) => {
    const [key, action] = permission.split(':');
    return hasPermission(user, key, action);
  })
);

export const hasAllPermissions = (user, permissions) => (
  permissions.every((permission) => {
    const [key, action] = permission.split(':');
    return hasPermission(user, key, action);
  })
);

export const getInitialPermissions = (user, catalog) => {
  const allowed = new Set(catalog.flatMap(({ key, actions }) => (
    actions.map((action) => `${key}:${action}`)
  )));
  if (user.role === 'Super Admin') return [...allowed].sort();
  if (user.permissionsConfigured === true) {
    return [...new Set((user.permissions || []).filter((permission) => allowed.has(permission)))].sort();
  }

  const configured = new Set((user.permissions || []).filter((permission) => allowed.has(permission)));
  if (user.role === 'Employee') {
    [
      'employee-profile:view',
      'employee-attendance:view',
      'employee-attendance:create',
      'employee-attendance:export',
      'employee-leave:view',
      'employee-leave:create',
      'employee-leave:delete',
      'employee-leave:export',
      'employee-payroll:view',
      'employee-payroll:download',
      'employee-payroll:export',
      'employee-claims:view',
      'employee-claims:create',
      'employee-claims:edit',
      'employee-claims:delete',
      'employee-claims:download',
      'employee-claims:export',
      'notifications:view',
      'notifications:edit',
      'profile:view',
      'profile:edit',
    ].forEach((permission) => {
      if (allowed.has(permission)) configured.add(permission);
    });
  } else {
    catalog.forEach(({ key, actions }) => {
      actions.forEach((action) => {
        if (hasPermission(user, key, action)) configured.add(`${key}:${action}`);
      });
    });
  }

  return [...configured];
};
