import dotenv from 'dotenv';

dotenv.config();

const port = Number(process.env.PORT ?? 5000);
const bcryptSaltRounds = Number(process.env.BCRYPT_SALT_ROUNDS ?? 12);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

if (!Number.isInteger(bcryptSaltRounds) || bcryptSaltRounds < 10 || bcryptSaltRounds > 15) {
  throw new Error('BCRYPT_SALT_ROUNDS must be an integer between 10 and 15.');
}

export const config = Object.freeze({
  port,
  nodeEnv: process.env.NODE_ENV ?? 'development',
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  mongoUri: process.env.MONGO_URI,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '1h',
  bcryptSaltRounds,
});

export function validateRuntimeConfig() {
  if (!config.mongoUri) {
    throw new Error('MONGO_URI is required to start the QueryLens application API.');
  }

  if (!config.jwtSecret || Buffer.byteLength(config.jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must contain at least 32 bytes.');
  }
}
