import { body, matchedData, validationResult } from 'express-validator';
import { HttpError } from '../utils/httpError.js';

const emailField = () =>
  body('email')
    .isString()
    .withMessage('Email must be a string.')
    .bail()
    .trim()
    .isEmail()
    .withMessage('Email must be valid.')
    .bail()
    .toLowerCase();

const passwordField = () =>
  body('password')
    .isString()
    .withMessage('Password must be a string.')
    .bail()
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters.')
    .bail()
    .custom((password) => Buffer.byteLength(password, 'utf8') <= 72)
    .withMessage('Password must be no more than 72 bytes.');

export const registerValidators = [
  body('name')
    .isString()
    .withMessage('Name must be a string.')
    .bail()
    .trim()
    .notEmpty()
    .withMessage('Name is required.')
    .bail()
    .isLength({ max: 100 })
    .withMessage('Name must be no more than 100 characters.'),
  emailField(),
  passwordField(),
];

export const loginValidators = [emailField(), passwordField()];

export function validateRequest(req, res, next) {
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

  req.validatedBody = matchedData(req, { locations: ['body'] });
  return next();
}
