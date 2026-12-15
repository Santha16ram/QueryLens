import bcrypt from 'bcrypt';
import User from '../models/User.js';
import { config } from '../config/env.js';
import { createAuthToken, verifyAuthToken } from '../utils/authToken.js';
import { HttpError } from '../utils/httpError.js';

function toPublicUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
  };
}

export function createAuthService({
  userModel = User,
  secret = config.jwtSecret,
  expiresIn = config.jwtExpiresIn,
  saltRounds = config.bcryptSaltRounds,
} = {}) {
  async function findUserForLogin(email) {
    return userModel.findOne({ email }).select('+passwordHash');
  }

  async function register({ name, email, password }) {
    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await userModel.findOne({ email: normalizedEmail });

    if (existingUser) {
      throw new HttpError('An account with this email already exists.', 409);
    }

    const passwordHash = await bcrypt.hash(password, saltRounds);
    let user;

    try {
      user = await userModel.create({
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
      });
    } catch (error) {
      if (error.code === 11000) {
        throw new HttpError('An account with this email already exists.', 409);
      }

      throw error;
    }

    return {
      user: toPublicUser(user),
      token: createAuthToken(user._id, { secret, expiresIn }),
    };
  }

  async function login({ email, password }) {
    const user = await findUserForLogin(email.trim().toLowerCase());
    const passwordMatches = user ? await bcrypt.compare(password, user.passwordHash) : false;

    if (!passwordMatches) {
      throw new HttpError('Invalid email or password.', 401);
    }

    return {
      user: toPublicUser(user),
      token: createAuthToken(user._id, { secret, expiresIn }),
    };
  }

  async function authenticate(token) {
    const payload = verifyAuthToken(token, { secret });
    const user = await userModel.findById(payload.sub);

    if (!user) {
      throw new HttpError('The account for this token is no longer available.', 401);
    }

    return toPublicUser(user);
  }

  return { register, login, authenticate };
}

export const authService = createAuthService();
