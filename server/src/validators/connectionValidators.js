import { body, matchedData, query, validationResult } from 'express-validator';
import { HttpError } from '../utils/httpError.js';

const databaseNameField = () =>
  query('database')
    .isString()
    .withMessage('Database must be a string.')
    .bail()
    .trim()
    .isLength({ min: 1, max: 63 })
    .withMessage('Database must be between 1 and 63 characters.')
    .bail()
    .matches(/^[^/\\.$"*<>:|?\u0000]+$/)
    .withMessage('Database contains characters not allowed in MongoDB database names.');

const collectionNameField = () =>
  query('collection')
    .isString()
    .withMessage('Collection must be a string.')
    .bail()
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage('Collection must be between 1 and 255 characters.')
    .bail()
    .not().contains('\u0000')
    .withMessage('Collection cannot contain a null character.');

export const testConnectionValidators = [
  body('uri')
    .isString()
    .withMessage('Connection URI must be a string.')
    .bail()
    .trim()
    .isLength({ min: 1, max: 2048 })
    .withMessage('Connection URI must be between 1 and 2048 characters.'),
];

export const collectionsValidators = [databaseNameField()];

export const indexesValidators = [databaseNameField(), collectionNameField()];

export function validateConnectionRequest(location) {
  return (req, res, next) => {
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

    const validated = matchedData(req, { locations: [location] });
    if (location === 'body') {
      req.validatedBody = validated;
    } else {
      req.validatedQuery = validated;
    }
    return next();
  };
}
