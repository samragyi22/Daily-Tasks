const { AppError, NotFoundError } = require('../errors/AppError');

function notFoundHandler(req, res, next) {
  next(new NotFoundError('ROUTE_NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found`));
}

/**
 * Centralized error-handling middleware returning a uniform JSON error envelope.
 */
function errorHandler(err, req, res, _next) {
  const requestId = req.requestId || 'unknown';

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      requestId,
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON payload',
      },
    });
  }

  if (err instanceof AppError) {
    const errorBody = {
      code: err.code,
      message: err.message,
    };
    if (err.details !== undefined) {
      errorBody.details = err.details;
    }

    return res.status(err.statusCode).json({
      success: false,
      requestId,
      error: errorBody,
    });
  }

  console.error(`[${new Date().toISOString()}] requestId=${requestId} Unhandled error:`, err);

  return res.status(500).json({
    success: false,
    requestId,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
