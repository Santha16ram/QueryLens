import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { config } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authService } from './services/authService.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createConnectionRoutes } from './routes/connectionRoutes.js';
import { createQueryRoutes } from './routes/queryRoutes.js';
import { createAnalysisRoutes } from './routes/analysisRoutes.js';
import { analysisHistoryService as defaultAnalysisHistoryService } from './services/analysisHistoryService.js';
import { sendError } from './utils/apiResponse.js';
import healthRoutes from './routes/healthRoutes.js';

export function createApp({
  auth = authService,
  connectionManager,
  targetDatabaseService,
  queryExecutionService,
  analysisHistoryService = defaultAnalysisHistoryService,
} = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: config.clientOrigin,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );
  app.use(express.json({ limit: '16kb' }));
  app.use(
    '/api',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 100,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) =>
        sendError(res, {
          message: 'Too many requests. Try again later.',
          statusCode: 429,
        }),
    }),
  );

  app.use('/api/health', healthRoutes);
  app.use('/api/v1/auth', createAuthRoutes(auth));
  app.use(
    '/api/v1/connections',
    createConnectionRoutes({ authService: auth, connectionManager, targetDatabaseService }),
  );
  app.use(
    '/api/v1/queries',
    createQueryRoutes({
      authService: auth,
      connectionManager,
      targetDatabaseService,
      queryExecutionService,
      analysisHistoryService,
    }),
  );
  app.use(
    '/api/v1/analysis',
    createAnalysisRoutes({ authService: auth, analysisService: analysisHistoryService }),
  );
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;
