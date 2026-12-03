const requireLeavePermission = (action) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  if (req.user.permissionsConfigured === true && req.permissionAuthorized) return next();

  const permissions = req.user.permissions || [];
  if (
    req.user.role === 'Super Admin'
    || permissions.includes(`leaves:${action}`)
    || permissions.includes(action)
  ) {
    return next();
  }

  return res.status(403).json({
    success: false,
    message: `You do not have permission to ${action} leaves.`,
  });
};

export default requireLeavePermission;
