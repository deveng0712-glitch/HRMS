const requireAttendancePermission = (action) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  if (req.user.permissionsConfigured === true && req.permissionAuthorized) return next();

  const permissions = req.user.permissions || [];
  if (
    req.user.role === 'Super Admin'
    || permissions.includes('manage')
    || permissions.includes(action)
    || permissions.includes(`attendance:${action}`)
  ) {
    return next();
  }

  return res.status(403).json({
    success: false,
    message: `You do not have permission to ${action} attendance.`,
  });
};

export default requireAttendancePermission;
