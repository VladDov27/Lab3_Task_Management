import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-access-secret-key-min-32-characters';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret-key-min-32-characters';

export function generateAccessToken(userId, role = 'USER') {
  return jwt.sign({ userId, role }, JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '15m',
  });
}

export function generateRefreshToken(userId) {
  return jwt.sign({ userId }, JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  });
}

export function verifyAccessToken(token) {
  if (!token) {
    throw new Error('Token is required');
  }
  return jwt.verify(token, JWT_SECRET);
}

export function verifyRefreshToken(token) {
  if (!token) {
    throw new Error('Refresh token is required');
  }
  return jwt.verify(token, JWT_REFRESH_SECRET);
}
