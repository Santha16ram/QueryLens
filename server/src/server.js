import app from './app.js';
import mongoose from 'mongoose';
import { connectApplicationDatabase } from './config/database.js';
import { config, validateRuntimeConfig } from './config/env.js';

async function startServer() {
  validateRuntimeConfig();
  await connectApplicationDatabase();

  const server = app.listen(config.port, () => {
    console.log(`QueryLens API listening on port ${config.port}`);
  });

  let isShuttingDown = false;
  const shutdown = (signal) => {
    if (isShuttingDown) {
      return;
    }

    isShuttingDown = true;
    console.log(`${signal} received; closing QueryLens API.`);
    server.close(async (serverError) => {
      try {
        await mongoose.disconnect();
        if (serverError) {
          throw serverError;
        }
      } catch (error) {
        console.error('Failed to close the QueryLens API cleanly.', error);
        process.exitCode = 1;
      }
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((error) => {
  console.error('Unable to start the QueryLens API.', error);
  process.exitCode = 1;
});
