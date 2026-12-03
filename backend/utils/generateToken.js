import jwt from 'jsonwebtoken';

export const generateAccessToken = (user) => jwt.sign(
  {
    id: user._id,
    email: user.email,
    role: user.role,
    permissions: user.permissions || [],
    authVersion: user.authVersion || 0,
  },
  process.env.JWT_SECRET,
  { expiresIn: '15m' }
);

export const generateRefreshToken = (user) => jwt.sign(
  {
    id: user._id,
    email: user.email,
    authVersion: user.authVersion || 0,
  },
  process.env.JWT_REFRESH_SECRET,
  { expiresIn: '7d' }
);
