const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { RoomScheduler, BookingError } = require('../src/scheduler');

describe('Coworking Room Scheduler — Overlap & Validation CI Suite', () => {
  it('books an available room and allows back-to-back reservations', () => {
    const scheduler = new RoomScheduler();

    const first = scheduler.bookRoom({
      roomId: 'room-pod-a',
      memberId: 'mem-1',
      attendees: 2,
      startTime: '2026-12-02T10:00:00Z',
      endTime: '2026-12-02T11:00:00Z',
    });
    assert.equal(first.id, 'bkg-1');

    const second = scheduler.bookRoom({
      roomId: 'room-pod-a',
      memberId: 'mem-2',
      attendees: 1,
      startTime: '2026-12-02T11:00:00Z',
      endTime: '2026-12-02T12:00:00Z',
    });
    assert.equal(second.id, 'bkg-2');
    assert.equal(scheduler.listBookings('room-pod-a').length, 2);
  });

  it('rejects partial overlapping reservations in the same room', () => {
    const scheduler = new RoomScheduler();

    scheduler.bookRoom({
      roomId: 'room-huddle-b',
      memberId: 'mem-1',
      attendees: 4,
      startTime: '2026-12-02T10:00:00Z',
      endTime: '2026-12-02T11:00:00Z',
    });

    assert.throws(
      () =>
        scheduler.bookRoom({
          roomId: 'room-huddle-b',
          memberId: 'mem-2',
          attendees: 3,
          startTime: '2026-12-02T10:30:00Z',
          endTime: '2026-12-02T11:30:00Z',
        }),
      (err) => err instanceof BookingError && err.code === 'BOOKING_CONFLICT'
    );
  });

  it('allows the same time slot in a different room', () => {
    const scheduler = new RoomScheduler();

    scheduler.bookRoom({
      roomId: 'room-pod-a',
      memberId: 'mem-1',
      attendees: 2,
      startTime: '2026-12-02T10:00:00Z',
      endTime: '2026-12-02T11:00:00Z',
    });

    const otherRoom = scheduler.bookRoom({
      roomId: 'room-board-c',
      memberId: 'mem-2',
      attendees: 8,
      startTime: '2026-12-02T10:00:00Z',
      endTime: '2026-12-02T11:00:00Z',
    });

    assert.equal(otherRoom.roomId, 'room-board-c');
  });

  it('rejects bookings that exceed room capacity or have invalid time ranges', () => {
    const scheduler = new RoomScheduler();

    assert.throws(
      () =>
        scheduler.bookRoom({
          roomId: 'room-pod-a',
          memberId: 'mem-1',
          attendees: 5,
          startTime: '2026-12-02T10:00:00Z',
          endTime: '2026-12-02T11:00:00Z',
        }),
      (err) => err instanceof BookingError && err.code === 'CAPACITY_EXCEEDED'
    );

    assert.throws(
      () =>
        scheduler.bookRoom({
          roomId: 'room-pod-a',
          memberId: 'mem-1',
          attendees: 2,
          startTime: '2026-12-02T11:00:00Z',
          endTime: '2026-12-02T10:00:00Z',
        }),
      (err) => err instanceof BookingError && err.code === 'INVALID_TIME_RANGE'
    );
  });
});
