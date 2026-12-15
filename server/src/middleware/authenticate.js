import { HttpError } from '../utils/httpError.js';

export function createAuthenticationMiddleware(authService) {
  return async function authenticateRequest(req, res, next) {
    const authorization = req.get('authorization');
    const match = authorization?.match(/^Bearer ([^\s]+)$/i);

    if (!match) {
      throw new HttpError('A Bearer authentication token is required.', 401);
    }

    req.user = await authService.authenticate(match[1]);
    next();
  };
}
