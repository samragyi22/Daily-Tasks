# Customer Support Desk — Redis Caching

A cache-aside Redis implementation for the **Customer Support Desk** (`GET /api/tickets/sla-summary?priority=...`), reducing database aggregation load on agent SLA dashboards while keeping ticket assignments and SLA breach counts fresh.

## Quick Start & Verification

```bash
cd "Day 12 - Customer-Support-Desk-Redis-Cache"
npm install
docker compose up -d --wait
npm test
docker compose down -v
```

## Cache Design

- **Read-Heavy Endpoint**: `GET /api/tickets/sla-summary?priority=all|critical|high|medium|low` (polled frequently by support agents and SLA monitoring dashboards).
- **Cache Key**: `support:sla-summary:v1:priority:<priority>` (e.g., `support:sla-summary:v1:priority:critical`). Versioned (`v1`) so payload schema changes can roll out cleanly.
- **TTL**: `30s` (`CACHE_TTL_SECONDS=30`). Short enough that time-dependent `slaBreached` flags never stay stale for more than 30 seconds even without ticket mutations, while absorbing dashboard polling bursts.
- **Invalidation Strategy**: Explicit key invalidation on write mutations (`POST /api/tickets`, `PATCH /api/tickets/:id/assign`, `PATCH /api/tickets/:id/resolve`) deletes both `support:sla-summary:v1:priority:<ticket.priority>` and `support:sla-summary:v1:priority:all`.
- **Cache-Miss Behavior**: Cache-aside (`getJson` → on miss, query backing store → `SET ... EX 30` → return with `X-Cache: MISS`). Subsequent reads return `X-Cache: HIT` with 0 DB queries.

## Measured Before / After Results (`tests/benchmark-and-verify.js`)

Tested against `redis:7-alpine` with a simulated `60ms` DB aggregation query:

| Scenario | `X-Cache` | Latency | Cumulative DB Queries |
|---|---|---|---|
| Cold request (cache miss) | `MISS` | `67.48 ms` | `1` |
| 10 warm requests (cache hits) | `HIT` | `0.73 ms` avg | `1` (`0` extra DB calls) |
| `PATCH /api/tickets/2/assign` + next `GET` | `MISS` | — | `2` (fresh `unassignedCount: 0`) |
| Redis unreachable (`127.0.0.1:6399`) | `BYPASS` | — | `1` (`200 OK` fallback) |

**Result**: ~92x faster warm reads (`0.73 ms` vs `67.48 ms`) and 90.9% fewer DB queries across the 11-read burst.

## Assumptions

- `30s` eventual staleness for `slaBreached` transitions (when no write occurs) is acceptable for live SLA dashboards.
- Ticket write rate is much lower than dashboard read/poll rate, making cache-aside + write invalidation effective.
- `support:sla-summary` payloads are small enough to serialize as single JSON strings in Redis.

## Failure Case Documented

**Redis Unreachable / Connection Timeout (Fail-Open Bypass):**
- If Redis crashes or is unreachable, `src/cache.js` uses a `500ms` `connectTimeout` with `reconnectStrategy: false` (for fast fail-open) and catches read/write/delete errors.
- Instead of returning `500 Internal Server Error` and taking down the support desk dashboard, the API logs the bypass, queries the backing store directly, and responds `200 OK` with `X-Cache: BYPASS`. (Verified in `tests/benchmark-and-verify.js` step 4 against closed port `6399`.)
