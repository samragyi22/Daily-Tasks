/**
 * Coworking Room Scheduler with synchronous overlap prevention and an
 * asynchronous background queue for door-access PIN + calendar invite provisioning.
 */
class CoworkingBookingSystem {
  constructor({ baseBackoffMs = 20, maxAttempts = 3 } = {}) {
    this.bookings = new Map();
    this.queue = [];
    this.dlq = [];
    this.jobsByIdempotencyKey = new Map();
    this.completedIdempotencyKeys = new Map();
    this.baseBackoffMs = baseBackoffMs;
    this.maxAttempts = maxAttempts;
    this.nextBookingId = 1;
    this.nextJobId = 1;
  }

  /**
   * Synchronous overlap check + reservation creation, followed by async job enqueue.
   */
  reserveRoom({ roomId, memberId, startTime, endTime }) {
    const startMs = Date.parse(startTime);
    const endMs = Date.parse(endTime);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      throw new Error('INVALID_TIME_RANGE');
    }

    for (const existing of this.bookings.values()) {
      if (existing.roomId === roomId && existing.startMs < endMs && startMs < existing.endMs) {
        throw new Error('BOOKING_CONFLICT');
      }
    }

    const bookingId = `bkg-${this.nextBookingId++}`;
    const booking = {
      id: bookingId,
      roomId,
      memberId,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      startMs,
      endMs,
      provisioningStatus: 'pending', // 'pending' | 'processing' | 'ready' | 'failed_dlq'
      userMessage: 'Room reserved! Generating door-access PIN and sending calendar invite...',
      doorPin: null,
      calendarInviteSent: false,
    };
    this.bookings.set(bookingId, booking);

    const job = this.enqueueProvisionJob(booking);
    return { booking, job };
  }

  enqueueProvisionJob(booking) {
    const idempotencyKey = `provision:${booking.id}:v1`;
    if (this.jobsByIdempotencyKey.has(idempotencyKey)) {
      return this.jobsByIdempotencyKey.get(idempotencyKey);
    }

    const job = {
      jobId: `job-${this.nextJobId++}`,
      idempotencyKey,
      type: 'booking.provision_access',
      bookingId: booking.id,
      roomId: booking.roomId,
      memberId: booking.memberId,
      startTime: booking.startTime,
      endTime: booking.endTime,
      attempt: 0,
      maxAttempts: this.maxAttempts,
      nextRunAtMs: Date.now(),
      status: 'queued',
    };

    this.jobsByIdempotencyKey.set(idempotencyKey, job);
    this.queue.push(job);
    return job;
  }

  getBookingView(bookingId) {
    const b = this.bookings.get(bookingId);
    if (!b) return null;
    return {
      id: b.id,
      roomId: b.roomId,
      provisioningStatus: b.provisioningStatus,
      userMessage: b.userMessage,
      doorPin: b.doorPin,
      calendarInviteSent: b.calendarInviteSent,
    };
  }

  /**
   * Processes queued jobs with exponential backoff retries, idempotency, and DLQ fallback.
   */
  async processAllJobs(provisionExternalFn) {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    while (this.queue.length > 0) {
      const job = this.queue.shift();
      const booking = this.bookings.get(job.bookingId);

      // Idempotency guard: never provision twice for the same idempotencyKey
      if (this.completedIdempotencyKeys.has(job.idempotencyKey)) {
        job.status = 'completed_duplicate_skipped';
        continue;
      }

      const waitMs = job.nextRunAtMs - Date.now();
      if (waitMs > 0) {
        await sleep(waitMs);
      }

      job.attempt += 1;
      job.status = 'processing';
      booking.provisioningStatus = 'processing';
      booking.userMessage = `Provisioning door PIN (attempt ${job.attempt}/${job.maxAttempts})...`;

      try {
        const result = await provisionExternalFn(job);
        this.completedIdempotencyKeys.set(job.idempotencyKey, result);
        job.status = 'completed';
        booking.provisioningStatus = 'ready';
        booking.doorPin = result.doorPin;
        booking.calendarInviteSent = true;
        booking.userMessage = `Ready! Door PIN: ${result.doorPin}. Calendar invite sent.`;
      } catch (err) {
        if (job.attempt < job.maxAttempts) {
          const backoffMs = this.baseBackoffMs * 2 ** (job.attempt - 1);
          job.status = 'retry_scheduled';
          job.nextRunAtMs = Date.now() + backoffMs;
          this.queue.push(job);
        } else {
          job.status = 'dead_lettered';
          job.lastError = err.message;
          job.failedAt = new Date().toISOString();
          this.dlq.push(job);
          booking.provisioningStatus = 'failed_dlq';
          booking.userMessage =
            'Room is reserved, but PIN delivery failed. Support has been notified.';
        }
      }
    }
  }
}

module.exports = { CoworkingBookingSystem };
