import mongoose from 'mongoose';
import { config } from './env.js';

export async function connectApplicationDatabase() {
  if (!config.mongoUri) {
    throw new Error('MONGO_URI is required to connect to the QueryLens application database.');
  }

  await mongoose.connect(config.mongoUri, {
    serverSelectionTimeoutMS: 10_000,
  });

  console.log('Connected to the QueryLens application database.');
}
