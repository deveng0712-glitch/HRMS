const requireClaimsPermission = (actions) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  if (req.user.permissionsConfigured === true && req.permissionAuthorized) return next();

  const allowedActions = Array.isArray(actions) ? actions : [actions];
  const permissions = req.user.permissions || [];
  if (
    req.user.role === 'Super Admin'
    || permissions.includes('manage')
    || allowedActions.some((action) => (
      permissions.includes(action)
      || permissions.includes(`claims:${action}`)
      || permissions.includes('claims:manage')
    ))
  ) {
    return next();
  }

  return res.status(403).json({
    success: false,
    message: `You do not have permission to ${allowedActions.join(' or ')} claims.`,
  });
};

export default requireClaimsPermission;
