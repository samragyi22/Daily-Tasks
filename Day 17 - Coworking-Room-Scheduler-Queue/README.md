# Coworking Room Scheduler — Queue & Background Jobs

Asynchronous background job queue for **door-access PIN generation & calendar invite provisioning** (`booking.provision_access`) after a coworking room reservation is confirmed.

## Setup

```bash
cd "Day 18 - Coworking-Room-Scheduler-Queue"
npm test
```

## Design & Decisions

1. **Why This Task Is Async (while Overlap Prevention Stays Sync)**
   - Room overlap checking and reservation locking happen **synchronously** in `reserveRoom()` so two members can never double-book a room.
   - Calling external smart-lock and email/calendar providers happens **asynchronously** via `booking.provision_access` so slow or flaky third-party APIs do not block booking confirmation latency.

2. **Job Payload**
   ```json
   {
     "jobId": "job-1",
     "idempotencyKey": "provision:bkg-1:v1",
     "type": "booking.provision_access",
     "bookingId": "bkg-1",
     "roomId": "room-pod-a",
     "memberId": "mem-101",
     "startTime": "2026-12-13T10:00:00.000Z",
     "endTime": "2026-12-13T11:00:00.000Z",
     "attempt": 0,
     "maxAttempts": 3
   }
   ```

3. **Retries & Exponential Backoff**
   - Transient failures retry up to `maxAttempts = 3` with exponential backoff (`baseBackoffMs * 2^(attempt - 1)`).

4. **Dead-Letter Queue (DLQ)**
   - After 3 failed attempts, the job moves to `dlq` with `lastError` and `failedAt`, and `booking.provisioningStatus` becomes `failed_dlq`. Crucially, the room reservation itself stays intact so the slot is not lost.

5. **Idempotency**
   - `enqueueProvisionJob` deduplicates by `idempotencyKey` (`provision:<bookingId>:v1`), and the worker checks `completedIdempotencyKeys` before calling external providers so duplicate deliveries never generate multiple door PINs or duplicate emails.

6. **What the User Sees While Processing**
   - `pending`: *"Room reserved! Generating door-access PIN and sending calendar invite..."*
   - `processing`: *"Provisioning door PIN (attempt 1/3)..."*
   - `ready`: *"Ready! Door PIN: 482910. Calendar invite sent."*
   - `failed_dlq`: *"Room is reserved, but PIN delivery failed. Support has been notified."*
