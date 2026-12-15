import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createAuthController } from '../controllers/authController.js';
import { createAuthenticationMiddleware } from '../middleware/authenticate.js';
import { sendError } from '../utils/apiResponse.js';
import { loginValidators, registerValidators, validateRequest } from '../validators/authValidators.js';

export function createAuthRoutes(authService) {
  const router = Router();
  const controller = createAuthController(authService);

  router.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 10,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) =>
        sendError(res, {
          message: 'Too many authentication attempts. Try again later.',
          statusCode: 429,
        }),
    }),
  );
  router.post('/register', registerValidators, validateRequest, controller.register);
  router.post('/login', loginValidators, validateRequest, controller.login);
  router.get('/me', createAuthenticationMiddleware(authService), controller.me);

  return router;
}
