import { hasPermission } from '../services/permissions.js';

const requireProfileEditPermission = (req, res, next) => {
  if (req.user?.mustChangePassword || (
    hasPermission(req.user, 'profile', 'view')
    && hasPermission(req.user, 'profile', 'edit')
  )) {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: 'You do not have permission to change your password.',
  });
};

export default requireProfileEditPermission;
