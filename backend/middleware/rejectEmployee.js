const rejectEmployee = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  if (req.user.role === 'Employee') {
    return res.status(403).json({ success: false, message: 'Use the employee self-service portal to access your records.' });
  }

  return next();
};

export default rejectEmployee;
