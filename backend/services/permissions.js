export const isSuperAdmin = (user) => user?.role === 'Super Admin';

export const hasPermission = (user, key, action) => {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;

  const permissions = user.permissions || [];
  const permission = `${key}:${action}`;

  if (user.permissionsConfigured === true) {
    return permissions.includes(permission);
  }

  if (user.role === 'Employee' && (
    key.startsWith('employee-') || key === 'notifications' || key === 'profile'
  )) {
    return true;
  }

  const legacyPage = key.startsWith('leave-') ? 'leaves' : key;
  const legacyActions = action === 'create' ? ['create', 'add'] : [action];
  return permissions.includes('manage')
    || permissions.includes(`${key}:manage`)
    || permissions.includes(permission)
    || permissions.includes(`${legacyPage}:${action}`)
    || legacyActions.some((legacyAction) => permissions.includes(legacyAction))
    || (action === 'view' && permissions.includes('view'));
};
