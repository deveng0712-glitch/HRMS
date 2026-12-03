const authorize = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  const role = req.user.role;
  if (allowedRoles.length && !allowedRoles.includes(role)) {
    return res.status(403).json({ success: false, message: 'Forbidden: insufficient privileges' });
  }

  next();
};

export default authorize;
