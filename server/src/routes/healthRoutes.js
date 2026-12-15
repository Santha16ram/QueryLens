import { Router } from 'express';
import { sendSuccess } from '../utils/apiResponse.js';

const healthRoutes = Router();

healthRoutes.get('/', (req, res) =>
  sendSuccess(res, {
    data: { status: 'ok', service: 'querylens-api' },
    message: 'API is healthy.',
  }),
);

export default healthRoutes;
