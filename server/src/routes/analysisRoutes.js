import { Router } from 'express';
import { createAnalysisController } from '../controllers/analysisController.js';
import { createAuthenticationMiddleware } from '../middleware/authenticate.js';
import { analysisHistoryService } from '../services/analysisHistoryService.js';
import {
  compareValidators,
  historyValidators,
  reportIdValidators,
  validateAnalysisRequest,
} from '../validators/analysisValidators.js';

export function createAnalysisRoutes({
  authService,
  analysisService = analysisHistoryService,
} = {}) {
  const router = Router();
  const controller = createAnalysisController(analysisService);

  router.use(createAuthenticationMiddleware(authService));
  router.get('/history', historyValidators, validateAnalysisRequest, controller.history);
  router.get('/compare', compareValidators, validateAnalysisRequest, controller.compare);
  router.get('/:id', reportIdValidators, validateAnalysisRequest, controller.get);
  router.delete('/:id', reportIdValidators, validateAnalysisRequest, controller.delete);

  return router;
}
