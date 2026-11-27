const crypto = require('crypto');

const rooms = [
  {
    id: 'room-pod-a',
    name: 'Focus Pod A',
    capacity: 2,
    floor: 1,
    amenities: ['whiteboard', 'monitor'],
  },
  {
    id: 'room-huddle-b',
    name: 'Huddle Room B',
    capacity: 6,
    floor: 2,
    amenities: ['tv', 'whiteboard', 'video-conf'],
  },
  {
    id: 'room-board-c',
    name: 'Boardroom C',
    capacity: 12,
    floor: 3,
    amenities: ['projector', 'video-conf', 'soundproof'],
  },
];

const bookings = [];

function listRooms() {
  return rooms;
}

function findRoom(roomId) {
  return rooms.find((room) => room.id === roomId) || null;
}

function listBookings(roomId) {
  const items = roomId ? bookings.filter((b) => b.roomId === roomId) : bookings;
  return [...items].sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
}

/**
 * Half-open interval overlap check: [startA, endA) overlaps [startB, endB)
 * iff startA < endB && startB < endA. Back-to-back bookings are permitted.
 */
function findOverlappingBooking(roomId, startMs, endMs) {
  return (
    bookings.find((b) => {
      if (b.roomId !== roomId) return false;
      const existingStart = Date.parse(b.startTime);
      const existingEnd = Date.parse(b.endTime);
      return existingStart < endMs && startMs < existingEnd;
    }) || null
  );
}

function createBooking({ roomId, memberId, title, attendees, startTime, endTime }) {
  const booking = {
    id: `bkg-${crypto.randomUUID().slice(0, 8)}`,
    roomId,
    memberId,
    title,
    attendees,
    startTime,
    endTime,
    createdAt: new Date().toISOString(),
  };
  bookings.push(booking);
  return booking;
}

function deleteBooking(bookingId) {
  const index = bookings.findIndex((b) => b.id === bookingId);
  if (index === -1) return null;
  const [removed] = bookings.splice(index, 1);
  return removed;
}

function resetBookings() {
  bookings.length = 0;
}

module.exports = {
  listRooms,
  findRoom,
  listBookings,
  findOverlappingBooking,
  createBooking,
  deleteBooking,
  resetBookings,
};
