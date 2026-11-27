const express = require('express');
const { ValidationError, NotFoundError, ConflictError } = require('../errors/AppError');
const { validateCreateBooking } = require('../middleware/validateBooking');
const {
  listRooms,
  findRoom,
  listBookings,
  findOverlappingBooking,
  createBooking,
  deleteBooking,
} = require('../data/store');

const router = express.Router();

router.get('/rooms', (req, res) => {
  res.json({
    success: true,
    requestId: req.requestId,
    data: listRooms(),
  });
});

router.get('/bookings', (req, res, next) => {
  const { roomId } = req.query;
  if (roomId !== undefined && (typeof roomId !== 'string' || !roomId.trim())) {
    return next(new ValidationError('Query parameter roomId must be a non-empty string'));
  }

  const trimmedRoomId = roomId ? roomId.trim() : undefined;
  if (trimmedRoomId && !findRoom(trimmedRoomId)) {
    return next(new NotFoundError('ROOM_NOT_FOUND', `Room '${trimmedRoomId}' does not exist`));
  }

  return res.json({
    success: true,
    requestId: req.requestId,
    data: listBookings(trimmedRoomId),
  });
});

router.post('/bookings', validateCreateBooking, (req, res, next) => {
  const { roomId, memberId, title, attendees, startTime, endTime, startMs, endMs } =
    req.validatedBooking;

  const room = findRoom(roomId);
  if (!room) {
    return next(
      new NotFoundError('ROOM_NOT_FOUND', `Coworking room '${roomId}' was not found`, {
        availableRooms: listRooms().map((r) => r.id),
      })
    );
  }

  if (attendees > room.capacity) {
    return next(
      new ValidationError(
        `Room '${room.name}' has a maximum capacity of ${room.capacity} attendees`,
        [
          {
            field: 'attendees',
            message: `Requested ${attendees} attendees, but '${roomId}' capacity is ${room.capacity}`,
          },
        ]
      )
    );
  }

  const conflict = findOverlappingBooking(roomId, startMs, endMs);
  if (conflict) {
    return next(
      new ConflictError(
        'BOOKING_CONFLICT',
        `Room '${room.name}' is already booked during ${conflict.startTime} - ${conflict.endTime}`,
        {
          conflictingBookingId: conflict.id,
          roomId: conflict.roomId,
          existingStartTime: conflict.startTime,
          existingEndTime: conflict.endTime,
        }
      )
    );
  }

  const booking = createBooking({
    roomId,
    memberId,
    title,
    attendees,
    startTime,
    endTime,
  });

  return res.status(201).json({
    success: true,
    requestId: req.requestId,
    data: booking,
  });
});

router.delete('/bookings/:id', (req, res, next) => {
  const removed = deleteBooking(req.params.id);
  if (!removed) {
    return next(new NotFoundError('BOOKING_NOT_FOUND', `Booking '${req.params.id}' was not found`));
  }

  return res.json({
    success: true,
    requestId: req.requestId,
    data: removed,
  });
});

module.exports = router;
