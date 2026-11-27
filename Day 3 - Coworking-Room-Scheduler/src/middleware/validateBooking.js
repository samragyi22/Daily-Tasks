const { ValidationError } = require('../errors/AppError');

const MIN_DURATION_MINUTES = 15;
const MAX_DURATION_MINUTES = 480; // 8 hours
const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Validates POST /api/bookings payload for coworking room reservations.
 */
function validateCreateBooking(req, res, next) {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return next(new ValidationError('Request body must be a JSON object'));
  }

  const errors = [];
  const { roomId, memberId, title, attendees, startTime, endTime } = body;

  if (typeof roomId !== 'string' || !roomId.trim()) {
    errors.push({ field: 'roomId', message: 'roomId must be a non-empty string' });
  }

  if (typeof memberId !== 'string' || !memberId.trim()) {
    errors.push({ field: 'memberId', message: 'memberId must be a non-empty string' });
  }

  if (typeof title !== 'string' || title.trim().length < 3 || title.trim().length > 100) {
    errors.push({ field: 'title', message: 'title must be a string between 3 and 100 characters' });
  }

  if (!Number.isInteger(attendees) || attendees < 1) {
    errors.push({ field: 'attendees', message: 'attendees must be an integer >= 1' });
  }

  const startValidFormat = typeof startTime === 'string' && ISO_DATETIME_REGEX.test(startTime);
  const endValidFormat = typeof endTime === 'string' && ISO_DATETIME_REGEX.test(endTime);
  const startMs = startValidFormat ? Date.parse(startTime) : NaN;
  const endMs = endValidFormat ? Date.parse(endTime) : NaN;

  if (!startValidFormat || Number.isNaN(startMs)) {
    errors.push({
      field: 'startTime',
      message: 'startTime must be a valid ISO-8601 datetime with timezone (e.g. 2026-11-27T10:00:00Z)',
    });
  }

  if (!endValidFormat || Number.isNaN(endMs)) {
    errors.push({
      field: 'endTime',
      message: 'endTime must be a valid ISO-8601 datetime with timezone (e.g. 2026-11-27T11:00:00Z)',
    });
  }

  if (!Number.isNaN(startMs) && !Number.isNaN(endMs)) {
    if (startMs < Date.now() - 60_000) {
      errors.push({ field: 'startTime', message: 'startTime cannot be in the past' });
    }

    if (endMs <= startMs) {
      errors.push({ field: 'endTime', message: 'endTime must be strictly after startTime' });
    } else {
      const durationMinutes = (endMs - startMs) / 60_000;
      if (durationMinutes < MIN_DURATION_MINUTES) {
        errors.push({
          field: 'endTime',
          message: `Booking duration must be at least ${MIN_DURATION_MINUTES} minutes`,
        });
      }
      if (durationMinutes > MAX_DURATION_MINUTES) {
        errors.push({
          field: 'endTime',
          message: `Booking duration cannot exceed ${MAX_DURATION_MINUTES} minutes (8 hours)`,
        });
      }
    }
  }

  if (errors.length > 0) {
    return next(new ValidationError('Invalid booking request', errors));
  }

  req.validatedBooking = {
    roomId: roomId.trim(),
    memberId: memberId.trim(),
    title: title.trim(),
    attendees,
    startTime: new Date(startMs).toISOString(),
    endTime: new Date(endMs).toISOString(),
    startMs,
    endMs,
  };

  return next();
}

module.exports = {
  validateCreateBooking,
};
