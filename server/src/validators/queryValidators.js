import { validateQueryRequest } from '../utils/queryValidation.js';

export function validateQueryExecutionRequest(req, res, next) {
  try {
    req.validatedQuery = validateQueryRequest(req.body);
    next();
  } catch (error) {
    next(error);
  }
}
