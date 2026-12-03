import Employee from '../models/Employee.js';

const requireEmployeeProfile = async (req, res, next) => {
  const employee = await Employee.findOne({
    user: req.user._id,
    tenantId: req.user.tenantId,
    isDeleted: { $ne: true },
    employmentStatus: { $nin: ['Inactive', 'Terminated'] },
  });

  if (!employee) {
    return res.status(403).json({
      success: false,
      message: 'No active employee profile is linked to this account. Contact your HR administrator.',
    });
  }

  req.employee = employee;
  return next();
};

export default requireEmployeeProfile;
