# Customer Support Desk — System Design Fundamentals

Component-level architecture for a **Customer Support Desk** (ticket priority, agent assignment, and SLA tracking), with justified component choices, failure boundaries, scaling options, and an executable verification suite.

## Component-Level Architecture

```mermaid
flowchart LR
    C["Customer Portal / Agent Dashboard"] --> LB["API Gateway / Load Balancer"]
    LB --> API["Support Desk API (Stateless Nodes)"]

    API -->|"ACID writes & atomic claim"| PG[("PostgreSQL Primary")]
    PG -.->|"Async replication"| PGR[("PostgreSQL Read Replica")]

    API -->|"Cache-aside (30s TTL)"| REDIS[("Redis Cache & Priority Queue")]
    API -.->|"Read fallback on cache miss/outage"| PGR

    REDIS -->|"critical / high / low queues"| WORKER["SLA & Auto-Assignment Worker"]
    WORKER -->|"Assign & mark sla_breached"| PG
```

## Component Choices & Justifications

- **API (`Support Desk API`)**: Stateless HTTP/REST nodes behind a load balancer. Keeping API nodes stateless lets us scale horizontally and deploy zero-downtime rolling updates.
- **Database (`PostgreSQL Primary + Read Replica`)**:
  - *Why*: Ticket assignment requires **ACID transactions / optimistic locking** (`WHERE id = $1 AND version = $2 AND assignee IS NULL`) so two agents can never claim the same ticket simultaneously. Relational indexing on `(status, priority, sla_due_at)` cleanly supports SLA queries.
- **Cache (`Redis`, 30s TTL)**:
  - *Why*: Support agent dashboards poll `GET /api/tickets/sla-summary` every few seconds. Caching aggregated counts per priority absorbs polling bursts and protects Postgres.
- **Queue & Worker (`Redis Priority Queue + SLA Worker`)**:
  - *Why*: Auto-assigning agents and scanning for SLA breaches should not block `POST /api/tickets` response latency, and `critical` (1h SLA) tickets must preempt `low` (72h SLA) backlogs.

## Bottleneck, Failure Boundary & Scaling Option

- **Primary Bottleneck**: High-frequency dashboard polling (`GET /api/tickets/sla-summary`) combined with periodic SLA breach scans (`WHERE status != 'resolved' AND sla_due_at < NOW()`) on the Postgres primary.
- **Failure Boundary**: Redis and the async SLA Worker sit behind a **fail-open / DB-reconciliation boundary**:
  - If Redis is unreachable, `Support Desk API` bypasses the cache (`DB_BYPASS`) and reads from Postgres.
  - If the SLA Worker crashes, `POST /api/tickets` still commits `status = 'open'` to Postgres (`201 Created`). When the worker restarts, it reconciles unassigned `open` tickets directly from Postgres.
- **Scaling Option**:
  - **Horizontal API + Read Replica + Partitioned Priority Queues**: Add stateless API instances behind the load balancer, route read-heavy SLA summary misses to a **Postgres Read Replica**, and dedicate separate worker pools to `critical`/`high` queues so a spike in `low`-priority tickets never starves urgent SLA escalations.

## Assumptions

- Ticket creation rate is moderate compared to dashboard read/poll rate (making cache-aside effective).
- `30s` eventual consistency on cached SLA summary counts is acceptable, while ticket claims (`PATCH /assign`) always hit the Postgres primary synchronously.
- Single-region Postgres primary handles write throughput; read scaling is achieved via Read Replicas.

## Failure Case Documented

**Redis Cache + SLA Worker Outage During Ticket Spike:**
- If both Redis and the SLA Worker go down, `POST /api/tickets` still succeeds (`201 Created`) by writing directly to Postgres, and `GET /api/tickets/sla-summary` degrades gracefully to `DB_BYPASS` (higher DB load, zero downtime).
- Once the worker recovers, its reconciliation loop picks up any `status = 'open'` tickets left unassigned during the outage.

## How We Tested the Result (`npm test`)

Ran `node --test tests/architecture-sim.test.js` against `src/systemModel.js`:
1. **Atomic Assignment**: Two agents racing to claim the same ticket (`version: 1`) -> first succeeds (`200`), second is rejected (`409 ALREADY_ASSIGNED`).
2. **Priority Queue & SLA Breach**: Enqueued `low` then `critical` tickets -> worker processed `critical` first and recorded `SLA_BREACHED` after 90 minutes.
3. **Failure Boundary & Recovery**: Disabled both cache and worker -> `createTicket` returned `201`, `getSlaSummary` returned `DB_BYPASS`, and re-enabling the worker reconciled the unassigned ticket to `in_progress`.
