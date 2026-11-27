class AppError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} code
   * @param {string} message
   * @param {unknown} [details]
   */
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

class ValidationError extends AppError {
  constructor(message = 'Input validation failed', details = undefined) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

class NotFoundError extends AppError {
  constructor(code = 'NOT_FOUND', message = 'Resource not found', details = undefined) {
    super(404, code, message, details);
  }
}

class ConflictError extends AppError {
  constructor(code = 'BOOKING_CONFLICT', message = 'Booking overlaps with an existing reservation', details = undefined) {
    super(409, code, message, details);
  }
}

module.exports = {
  AppError,
  ValidationError,
  NotFoundError,
  ConflictError,
};
