import { matchedData, param, query, validationResult } from 'express-validator';
import { HttpError } from '../utils/httpError.js';

const HISTORY_SORT_FIELDS = [
  'createdAt',
  'executionTimeMs',
  'docsExamined',
  'docsReturned',
  'keysExamined',
];

export const historyValidators = [
  query('page').optional().isInt({ min: 1, max: 1_000_000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('sortBy').optional().isIn(HISTORY_SORT_FIELDS),
  query('sortOrder').optional().isIn(['asc', 'desc']),
];

export const reportIdValidators = [param('id').isMongoId()];

export const compareValidators = [
  query('before').isMongoId(),
  query('after').isMongoId(),
  query('after').custom((value, { req }) => value !== req.query.before),
];

export function validateAnalysisRequest(req, res, next) {
  const errors = validationResult(req).array({ onlyFirstError: true });

  if (errors.length) {
    return next(
      new HttpError(
        'Request validation failed.',
        400,
        errors.map(({ path, msg }) => ({ field: path, message: msg })),
      ),
    );
  }

  req.validatedQuery = matchedData(req, { locations: ['query'] });
  req.validatedParams = matchedData(req, { locations: ['params'] });
  return next();
}
