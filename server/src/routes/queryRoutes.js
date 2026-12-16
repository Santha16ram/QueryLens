import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createQueryController } from '../controllers/queryController.js';
import { createAuthenticationMiddleware } from '../middleware/authenticate.js';
import { targetConnectionManager } from '../services/atlasTargetConnection.js';
import { createQueryExecutionService } from '../services/queryExecutionService.js';
import { createTargetDatabaseService } from '../services/targetDatabaseService.js';
import { analysisHistoryService as defaultAnalysisHistoryService } from '../services/analysisHistoryService.js';
import { sendError } from '../utils/apiResponse.js';
import { validateQueryExecutionRequest } from '../validators/queryValidators.js';

export function createQueryRoutes({
  authService,
  connectionManager = targetConnectionManager,
  targetDatabaseService = createTargetDatabaseService(connectionManager),
  queryExecutionService = createQueryExecutionService(connectionManager),
  analysisHistoryService = defaultAnalysisHistoryService,
} = {}) {
  const router = Router();
  const controller = createQueryController(
    queryExecutionService,
    targetDatabaseService,
    analysisHistoryService,
  );

  router.use(createAuthenticationMiddleware(authService));
  router.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 30,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) =>
        sendError(res, {
          message: 'Too many query execution requests. Try again later.',
          statusCode: 429,
        }),
    }),
  );
  router.post('/execute', validateQueryExecutionRequest, controller.execute);
  router.post('/explain', validateQueryExecutionRequest, controller.explain);
  router.post('/analyze', validateQueryExecutionRequest, controller.analyze);

  return router;
}
