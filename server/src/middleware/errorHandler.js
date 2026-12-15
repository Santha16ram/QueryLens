import { config } from '../config/env.js';
import { sendError } from '../utils/apiResponse.js';

export function notFoundHandler(req, res, next) {
  const error = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
  error.statusCode = 404;
  next(error);
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const errorStatus = error.statusCode ?? error.status;
  const statusCode =
    Number.isInteger(errorStatus) && errorStatus >= 400 && errorStatus < 600 ? errorStatus : 500;
  const message =
    statusCode >= 500 && config.nodeEnv === 'production'
      ? 'An unexpected server error occurred.'
      : error.message || 'An unexpected server error occurred.';

  if (statusCode >= 500) {
    console.error(error);
  }

  return sendError(res, { message, statusCode, details: error.details });
}
