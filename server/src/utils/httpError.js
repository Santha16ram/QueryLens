export class HttpError extends Error {
  constructor(message, statusCode, details) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.details = details;
  }
}
