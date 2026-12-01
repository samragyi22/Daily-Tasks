const ROOMS = [
  { id: 'room-pod-a', name: 'Focus Pod A', capacity: 2 },
  { id: 'room-huddle-b', name: 'Huddle Room B', capacity: 6 },
  { id: 'room-board-c', name: 'Boardroom C', capacity: 12 },
];

class BookingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BookingError';
    this.code = code;
  }
}

class RoomScheduler {
  constructor() {
    this.bookings = [];
    this.nextId = 1;
  }

  listRooms() {
    return ROOMS;
  }

  listBookings(roomId = null) {
    if (!roomId) return [...this.bookings];
    return this.bookings.filter((b) => b.roomId === roomId);
  }

  hasOverlap(existing, startMs, endMs) {
    // Failing-test scenario toggle: simulates a broken overlap check
    // that only catches exact same startTime instead of interval overlap.
    if (process.env.SIMULATE_REGRESSION === 'true') {
      return existing.startMs === startMs;
    }

    // Correct half-open interval overlap: [startA, endA) vs [startB, endB)
    return existing.startMs < endMs && startMs < existing.endMs;
  }

  bookRoom({ roomId, memberId, attendees, startTime, endTime }) {
    const room = ROOMS.find((r) => r.id === roomId);
    if (!room) {
      throw new BookingError('ROOM_NOT_FOUND', `Room '${roomId}' does not exist`);
    }

    if (!Number.isInteger(attendees) || attendees < 1) {
      throw new BookingError('INVALID_ATTENDEES', 'attendees must be an integer >= 1');
    }

    if (attendees > room.capacity) {
      throw new BookingError(
        'CAPACITY_EXCEEDED',
        `Room '${room.name}' capacity is ${room.capacity}, requested ${attendees}`
      );
    }

    const startMs = Date.parse(startTime);
    const endMs = Date.parse(endTime);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      throw new BookingError('INVALID_TIME_RANGE', 'endTime must be strictly after startTime');
    }

    const durationMinutes = (endMs - startMs) / 60_000;
    if (durationMinutes < 15) {
      throw new BookingError('DURATION_TOO_SHORT', 'Minimum booking duration is 15 minutes');
    }

    const conflict = this.bookings.find(
      (b) => b.roomId === roomId && this.hasOverlap(b, startMs, endMs)
    );
    if (conflict) {
      throw new BookingError(
        'BOOKING_CONFLICT',
        `Room '${room.name}' already booked during ${conflict.startTime} - ${conflict.endTime}`
      );
    }

    const booking = {
      id: `bkg-${this.nextId++}`,
      roomId,
      memberId,
      attendees,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      startMs,
      endMs,
    };
    this.bookings.push(booking);
    return booking;
  }

  cancelBooking(bookingId) {
    const index = this.bookings.findIndex((b) => b.id === bookingId);
    if (index === -1) return false;
    this.bookings.splice(index, 1);
    return true;
  }
}

module.exports = {
  RoomScheduler,
  BookingError,
};
