# Customer Support Desk — Docker Compose & Dependencies

A Docker Compose setup for a **Customer Support Desk** API (ticket priority, agent assignment, and SLA tracking) backed by **PostgreSQL 16**, demonstrating environment variables, named volume persistence, container health checks, and dependency readiness.

## Quick Start

```bash
cd "Day 7 - Customer-Support-Desk-Compose"
cp .env.example .env   # optional: customize ports, DB credentials, or SLA hours
docker compose up -d --build --wait
docker compose ps
```

Stop containers while keeping database data:

```bash
docker compose down
```

Stop containers and wipe the named volume:

```bash
docker compose down -v
```

## Architecture & Compose Features

- **Environment Variables (`.env.example`, `docker-compose.yml`)**: Configures `APP_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, and priority SLA windows (`SLA_CRITICAL_HOURS=1`, `SLA_HIGH_HOURS=4`, `SLA_MEDIUM_HOURS=24`, `SLA_LOW_HOURS=72`).
- **Named Volume (`support_desk_pgdata`)**: Mounted at `/var/lib/postgresql/data` in `db` so tickets survive `docker compose down` and container recreation.
- **Health Checks**:
  - `db`: `pg_isready -U $POSTGRES_USER -d $POSTGRES_DB` every `5s`.
  - `app`: Node `fetch('http://localhost:3000/health')` which executes `SELECT 1` against Postgres.
- **Dependency Readiness**: `app` uses `depends_on: db: condition: service_healthy` so the API container does not start until Postgres is accepting connections.

## Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Verifies API and Postgres connectivity (`SELECT 1`) |
| `POST` | `/api/tickets` | Creates a ticket (`critical`, `high`, `medium`, `low`) and computes `slaDueAt` |
| `GET` | `/api/tickets` | Lists tickets ordered by priority urgency and `slaDueAt`, with live `slaBreached` flag |
| `PATCH` | `/api/tickets/:id/assign` | Assigns an agent and moves `open` tickets to `in_progress` |
| `PATCH` | `/api/tickets/:id/resolve` | Marks a ticket `resolved` and records `resolvedAt` |

## Assumptions

- Single-node Postgres (`postgres:16-alpine`) is sufficient for this support desk service, and schema initialization (`CREATE TABLE IF NOT EXISTS tickets ...` in `src/db.js`) is idempotent across restarts.
- Port `3000` (or `APP_PORT` in `.env`) is free on the host.
- Fallback values in `docker-compose.yml` are strictly for local development; production deployments inject real credentials via `.env` or a secrets manager (never committed to Git).

## Failure Case Documented

**Premature App Startup Without `condition: service_healthy` (or Credential Mismatch on Existing Volume):**

- If `app` only used `depends_on: [db]` without `condition: service_healthy`, Compose starts `app` immediately after creating the `db` container—before Postgres finishes initializing. `initSchema()` fails with `ECONNREFUSED db:5432` and the app container crashes. Using `pg_isready` + `condition: service_healthy` guarantees `db` is accepting queries before `app` boots.
- Similarly, if `POSTGRES_PASSWORD` is changed in `.env` after `support_desk_pgdata` has already been initialized, Postgres keeps the original password stored in the volume and `app` fails with `28P01` authentication error until the volume is reset (`docker compose down -v`) or the role password is updated in SQL.

## How We Tested the Result

1. **Build & Healthy Startup**: Ran `docker compose up -d --build --wait` and `docker compose ps` — both `support-desk-db` and `support-desk-app` reached `healthy`.
2. **Health & Support Desk Workflow**:
   - `GET /health` returned `{"status":"ok","db":"connected"}`.
   - `POST /api/tickets` created a `critical` ticket with a 1-hour `slaDueAt` deadline.
   - `PATCH /api/tickets/1/assign` assigned `agent-maya` and transitioned status to `in_progress`.
3. **Persistence Verification**: Ran `docker compose down` (without `-v`), then `docker compose up -d --wait`, and queried `GET /api/tickets` — the assigned `critical` ticket was still present from `support_desk_pgdata`.
