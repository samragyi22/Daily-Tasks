const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { CoworkingBookingSystem } = require('../src/bookingQueue');

describe('Coworking Room Scheduler — Background Queue, Retries, DLQ & Idempotency', () => {
  it('1. Reserves room immediately with pending UI state, retries transient failure with backoff, and succeeds', async () => {
    const sys = new CoworkingBookingSystem({ baseBackoffMs: 10, maxAttempts: 3 });

    const { booking } = sys.reserveRoom({
      roomId: 'room-pod-a',
      memberId: 'mem-101',
      startTime: '2026-12-13T10:00:00Z',
      endTime: '2026-12-13T11:00:00Z',
    });

    // User immediately sees pending state while room slot is locked
    const initialView = sys.getBookingView(booking.id);
    assert.equal(initialView.provisioningStatus, 'pending');
    assert.match(initialView.userMessage, /Generating door-access PIN/);

    // Overlap is still blocked synchronously while job is pending
    assert.throws(
      () =>
        sys.reserveRoom({
          roomId: 'room-pod-a',
          memberId: 'mem-102',
          startTime: '2026-12-13T10:30:00Z',
          endTime: '2026-12-13T11:30:00Z',
        }),
      /BOOKING_CONFLICT/
    );

    // Fail first attempt (transient smart-lock timeout), succeed on attempt 2
    let calls = 0;
    await sys.processAllJobs(async () => {
      calls += 1;
      if (calls === 1) throw new Error('Smart-lock API 503');
      return { doorPin: '482910' };
    });

    assert.equal(calls, 2);
    assert.equal(sys.dlq.length, 0);
    const readyView = sys.getBookingView(booking.id);
    assert.equal(readyView.provisioningStatus, 'ready');
    assert.equal(readyView.doorPin, '482910');
    assert.equal(readyView.calendarInviteSent, true);
  });

  it('2. Moves permanently failing job to Dead-Letter Queue (DLQ) while keeping room reservation intact', async () => {
    const sys = new CoworkingBookingSystem({ baseBackoffMs: 5, maxAttempts: 3 });
    const { booking } = sys.reserveRoom({
      roomId: 'room-huddle-b',
      memberId: 'mem-202',
      startTime: '2026-12-13T14:00:00Z',
      endTime: '2026-12-13T15:00:00Z',
    });

    await sys.processAllJobs(async () => {
      throw new Error('SMTP & Smart-Lock gateway unreachable');
    });

    assert.equal(sys.dlq.length, 1);
    assert.equal(sys.dlq[0].attempt, 3);
    assert.equal(sys.dlq[0].lastError, 'SMTP & Smart-Lock gateway unreachable');

    const failedView = sys.getBookingView(booking.id);
    assert.equal(failedView.provisioningStatus, 'failed_dlq');
    assert.match(failedView.userMessage, /Room is reserved/);
  });

  it('3. Enforces idempotency on duplicate enqueue and duplicate worker execution', async () => {
    const sys = new CoworkingBookingSystem({ baseBackoffMs: 5, maxAttempts: 3 });
    const { booking, job } = sys.reserveRoom({
      roomId: 'room-board-c',
      memberId: 'mem-303',
      startTime: '2026-12-13T16:00:00Z',
      endTime: '2026-12-13T17:00:00Z',
    });

    // Re-enqueuing the same booking returns the same job without duplicating
    const duplicateEnqueue = sys.enqueueProvisionJob(booking);
    assert.equal(duplicateEnqueue.jobId, job.jobId);
    assert.equal(sys.queue.length, 1);

    let externalCalls = 0;
    await sys.processAllJobs(async () => {
      externalCalls += 1;
      return { doorPin: '991122' };
    });

    // Even if a duplicate job is pushed into queue manually, worker skips it idempotently
    sys.queue.push({ ...job, status: 'queued' });
    await sys.processAllJobs(async () => {
      externalCalls += 1;
      return { doorPin: '000000' };
    });

    assert.equal(externalCalls, 1);
    assert.equal(sys.getBookingView(booking.id).doorPin, '991122');
  });
});
