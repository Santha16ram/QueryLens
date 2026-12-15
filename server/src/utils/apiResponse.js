export function sendSuccess(
  res,
  { data = null, message = 'Request completed successfully.', statusCode = 200 } = {},
) {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}

export function sendError(res, { message, statusCode = 500, details }) {
  const error = { message };

  if (details?.length) {
    error.details = details;
  }

  return res.status(statusCode).json({
    success: false,
    error,
  });
}
