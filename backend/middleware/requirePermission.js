import { hasPermission } from '../services/permissions.js';

const requirePermission = (moduleKey, action) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  if (req.user.permissionsConfigured === true && req.permissionAuthorized) return next();

  if (hasPermission(req.user, moduleKey, action)) {
    return next();
  }

  return res.status(403).json({
    success: false,
    message: `You do not have permission to ${action} ${moduleKey}.`,
  });
};

export default requirePermission;
