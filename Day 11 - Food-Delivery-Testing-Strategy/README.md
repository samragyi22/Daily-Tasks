# Food Delivery Dashboard — Testing Strategy

Unit and integration test suite for the **Food Delivery Dashboard** (order status transitions and delivery ETA updates), using Node's built-in `node:test` runner and Express.

## Setup

```bash
cd "Day 11 - Food-Delivery-Testing-Strategy"
npm install
npm test
```

## Order Status & ETA State Diagram

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> confirmed
    pending --> cancelled: "etaMinutes = 0, etaTimestamp = null"
    confirmed --> preparing
    confirmed --> cancelled: "etaMinutes = 0, etaTimestamp = null"
    preparing --> out_for_delivery: "cap etaMinutes"
    preparing --> cancelled: "etaMinutes = 0, etaTimestamp = null"
    out_for_delivery --> delivered: "etaMinutes = 0"
    delivered --> [*]
    cancelled --> [*]
```

## API Example (`PATCH /api/orders/:id/status`)

**Valid Dispatch Update (`200 OK`)**
```json
PATCH /api/orders/ord-1a2b3c4d/status
{ "status": "out_for_delivery", "deliveryEtaMinutes": 12 }

-> 200 OK
{
  "success": true,
  "data": {
    "id": "ord-1a2b3c4d",
    "status": "out_for_delivery",
    "etaMinutes": 12
  }
}
```

**Invalid Cancellation After Dispatch (`422 Unprocessable Entity`)**
```json
PATCH /api/orders/ord-1a2b3c4d/status
{ "status": "cancelled" }

-> 422 Unprocessable Entity
{
  "success": false,
  "error": {
    "code": "INVALID_TRANSITION",
    "message": "Cannot transition order from 'out_for_delivery' to 'cancelled'",
    "details": { "currentStatus": "out_for_delivery", "allowedNextStatuses": ["delivered"] }
  }
}
```

## Test Setup, Assertions & Bugs Prevented

### Unit Tests (`tests/unit/orderRules.test.js`)
Pure function tests against `src/orderRules.js` (no HTTP server or network I/O, deterministic `now` timestamps):

1. **Edge Case 1 — Backward & Terminal Transition Guard**
   - *Assertions*: `preparing -> confirmed` and `delivered -> cancelled` throw `OrderRuleError('INVALID_TRANSITION')`.
   - *Bug prevented*: Stops out-of-order driver/kitchen webhook retries or double-clicks from reopening a completed order or cancelling an already-delivered meal.
2. **Edge Case 2 — Cancellation Cutoff After Dispatch**
   - *Assertions*: `preparing -> cancelled` succeeds, while `out_for_delivery -> cancelled` throws `INVALID_TRANSITION`.
   - *Bug prevented*: Prevents unpaid courier dispatch / free-food abuse by blocking self-serve cancellation once food is in transit.
3. **Edge Case 3 — ETA Zeroing, Dispatch Cap & Invalid Input Guards**
   - *Assertions*: `delivered` sets `etaMinutes = 0`, `cancelled` sets `etaMinutes = 0` and `etaTimestamp = null`, `out_for_delivery` caps `etaMinutes` at the current estimate, and `distanceKm <= 0` / `trafficMultiplier < 1.0` throw `INVALID_ETA_INPUT`.
   - *Bug prevented*: Prevents the dashboard from displaying "18 min remaining" on a cancelled/delivered order, jumping backwards to a larger ETA at pickup, or computing `NaN`/negative ETAs.

### Integration Test (`tests/integration/ordersApi.test.js`)
- *Setup*: `beforeEach` boots a fresh `createApp()` Express server on `127.0.0.1:0` (isolated in-memory store per test); `afterEach` closes the server cleanly.
- *Assertions*: Exercises `POST /api/orders` (`201`), `PATCH /api/orders/:id/status` (`confirmed` → `preparing` → `out_for_delivery`), `GET /api/orders/:id/eta` (`200`), invalid post-dispatch cancellation (`422 INVALID_TRANSITION` with `allowedNextStatuses`), and `delivered` (`200`, `etaMinutes: 0`).
- *Bug prevented*: Catches Express JSON parsing, route parameter wiring, and HTTP error-status mapping (`422` vs `500`) bugs that pure unit tests cannot see.
