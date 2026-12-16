import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createConnectionController } from '../controllers/connectionController.js';
import { createAuthenticationMiddleware } from '../middleware/authenticate.js';
import {
  collectionsValidators,
  indexesValidators,
  testConnectionValidators,
  validateConnectionRequest,
} from '../validators/connectionValidators.js';
import { sendError } from '../utils/apiResponse.js';
import { targetConnectionManager } from '../services/atlasTargetConnection.js';
import { createTargetDatabaseService } from '../services/targetDatabaseService.js';

export function createConnectionRoutes({
  authService,
  connectionManager = targetConnectionManager,
  targetDatabaseService = createTargetDatabaseService(connectionManager),
} = {}) {
  const router = Router();
  const controller = createConnectionController(connectionManager, targetDatabaseService);

  router.use(createAuthenticationMiddleware(authService));
  router.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 20,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) =>
        sendError(res, {
          message: 'Too many target connection requests. Try again later.',
          statusCode: 429,
        }),
    }),
  );
  router.post(
    '/test',
    testConnectionValidators,
    validateConnectionRequest('body'),
    controller.test,
  );
  router.get('/databases', controller.databases);
  router.get(
    '/collections',
    collectionsValidators,
    validateConnectionRequest('query'),
    controller.collections,
  );
  router.get(
    '/indexes',
    indexesValidators,
    validateConnectionRequest('query'),
    controller.indexes,
  );
  router.delete('/current', controller.disconnect);

  return router;
}
