import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { HttpError } from './httpError.js';

const tokenOptions = {
  algorithm: 'HS256',
  issuer: 'querylens',
  audience: 'querylens-api',
};

export function createAuthToken(
  userId,
  { secret = config.jwtSecret, expiresIn = config.jwtExpiresIn } = {},
) {
  if (!secret) {
    throw new Error('JWT_SECRET is required to sign authentication tokens.');
  }

  return jwt.sign(
    { sub: String(userId) },
    secret,
    {
      ...tokenOptions,
      expiresIn,
    },
  );
}

export function verifyAuthToken(token, { secret = config.jwtSecret } = {}) {
  if (!secret) {
    throw new Error('JWT_SECRET is required to verify authentication tokens.');
  }

  try {
    const payload = jwt.verify(token, secret, {
      algorithms: [tokenOptions.algorithm],
      issuer: tokenOptions.issuer,
      audience: tokenOptions.audience,
    });

    if (typeof payload === 'string' || typeof payload.sub !== 'string') {
      throw new HttpError('Invalid authentication token.', 401);
    }

    return payload;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new HttpError('Authentication token has expired.', 401);
    }

    if (error instanceof jwt.JsonWebTokenError) {
      throw new HttpError('Invalid authentication token.', 401);
    }

    throw error;
  }
}
