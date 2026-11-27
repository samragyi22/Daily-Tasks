# Coworking Room Scheduler API

An Express prototype for coworking room resource booking and overlap prevention, demonstrating custom request-context middleware, structured input validation, and centralized error handling.

## Setup

```bash
cd "Day 3 - Coworking-Room-Scheduler"
npm install
npm start
```

The server listens on `http://localhost:3000` (override with `PORT`).

To run the automated demonstration of valid, invalid, and overlapping requests:

```bash
npm test
```

## Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Health check |
| `GET` | `/api/rooms` | List available coworking rooms and capacities |
| `GET` | `/api/bookings` | List bookings (optional `?roomId=` filter) |
| `POST` | `/api/bookings` | Create a room booking (validates input, capacity, and overlaps) |
| `DELETE` | `/api/bookings/:id` | Cancel an existing booking |

## Design & Decisions

1. **Custom Request Context Middleware (`src/middleware/requestContext.js`)**
   - Reads an incoming `X-Request-Id` header or generates a UUID v4 via `crypto.randomUUID()`.
   - Attaches `req.requestId`, sets the `X-Request-Id` response header, and logs method, URL, status code, and duration on `res.finish`.
   - Every success and error response includes `requestId` so clients can correlate failures with server logs.

2. **Input Validation Middleware (`src/middleware/validateBooking.js`)**
   - Validates `roomId`, `memberId`, `title` (3–100 chars), `attendees` (integer `>= 1`), and ISO-8601 `startTime`/`endTime` with timezone offsets.
   - Enforces time-window rules: `startTime` cannot be in the past, `endTime` must be after `startTime`, and booking duration must be between 15 minutes and 8 hours.
   - Collects all field errors in a single pass instead of failing on the first field, returning `400 VALIDATION_ERROR` with a `details` array.

3. **Overlap Prevention & Half-Open Intervals (`src/data/store.js`, `src/routes/bookings.js`)**
   - Uses half-open interval comparison `[start, end)`: two bookings overlap iff `existingStart < requestedEnd && requestedStart < existingEnd`.
   - This allows back-to-back reservations (e.g., `10:00–11:00` followed immediately by `11:00–12:00`) while rejecting any partial or full overlap with `409 BOOKING_CONFLICT` and returning the conflicting booking ID and window.
   - Also checks room existence (`404 ROOM_NOT_FOUND`) and room capacity (`400 VALIDATION_ERROR`).

4. **Centralized Error Handling (`src/middleware/errorHandler.js`, `src/errors/AppError.js`)**
   - Route handlers and middleware forward typed `AppError` instances (`ValidationError`, `NotFoundError`, `ConflictError`) via `next(err)`.
   - Also handles unmatched routes (`404 ROUTE_NOT_FOUND`), malformed JSON payloads (`400 INVALID_JSON`), and unexpected errors (`500 INTERNAL_SERVER_ERROR`) without leaking stack traces.

## Example Requests

### Valid Booking (`201 Created`)

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -H "X-Request-Id: req-demo-1" \
  -d '{
    "roomId": "room-pod-a",
    "memberId": "mem-101",
    "title": "API Design Sync",
    "attendees": 2,
    "startTime": "2026-12-01T10:00:00Z",
    "endTime": "2026-12-01T11:00:00Z"
  }'
```

### Invalid Booking (`400 VALIDATION_ERROR`)

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -d '{
    "roomId": "",
    "memberId": "mem-102",
    "title": "Hi",
    "attendees": 0,
    "startTime": "2026-12-01T11:00:00Z",
    "endTime": "2026-12-01T10:00:00Z"
  }'
```

### Overlapping Booking (`409 BOOKING_CONFLICT`)

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -d '{
    "roomId": "room-pod-a",
    "memberId": "mem-103",
    "title": "Sprint Retro",
    "attendees": 2,
    "startTime": "2026-12-01T10:30:00Z",
    "endTime": "2026-12-01T11:30:00Z"
  }'
```
