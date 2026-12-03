import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const protect = async (req, res, next) => {
  try {
    if (req.user) return next();

    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

    if (!token) {
      return res.status(401).json({ success: false, message: 'Not authorized, no token found' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password');

    if (
      !user
      || !user.isActive
      || (decoded.authVersion || 0) !== (user.authVersion || 0)
    ) {
      return res.status(401).json({ success: false, message: 'User not found or inactive' });
    }

    const isPasswordSetupRequest = req.method === 'PUT'
      && `${req.baseUrl}${req.path}` === '/api/auth/change-password';
    if (user.mustChangePassword && !isPasswordSetupRequest) {
      return res.status(403).json({
        success: false,
        message: 'Change your temporary password before accessing the portal.',
        code: 'PASSWORD_CHANGE_REQUIRED',
      });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Token invalid or expired' });
  }
};

export default protect;
