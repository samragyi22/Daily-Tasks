const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createSupportSystem } = require('../src/systemModel');

describe('Customer Support Desk — System Design & Failure Boundary Tests', () => {
  it('1. Enforces atomic ticket assignment so two agents cannot claim the same ticket', () => {
    const sys = createSupportSystem();
    const created = sys.createTicket({ subject: 'Payment 500 error', priority: 'critical' });

    const agent1Claim = sys.claimTicketAtomic(created.data.id, 'agent-maya', 1);
    const agent2Claim = sys.claimTicketAtomic(created.data.id, 'agent-liam', 1);

    assert.equal(agent1Claim.status, 200);
    assert.equal(agent1Claim.data.assignee, 'agent-maya');
    assert.equal(agent2Claim.status, 409);
    assert.equal(agent2Claim.error, 'ALREADY_ASSIGNED');
  });

  it('2. Processes critical priority tickets before low priority and detects SLA breaches', () => {
    const sys = createSupportSystem();
    const t0 = Date.UTC(2026, 11, 10, 10, 0, 0);

    const low = sys.createTicket({ subject: 'Dark mode request', priority: 'low', nowMs: t0 });
    const critical = sys.createTicket({ subject: 'Auth outage', priority: 'critical', nowMs: t0 });

    // Advance 90 minutes: critical (60m SLA) is breached; low (4320m SLA) is not
    const result = sys.runWorkerTick(['agent-a', 'agent-b'], t0 + 90 * 60_000);
    assert.deepEqual(result.processedOrder, [critical.data.id, low.data.id]);
    assert.deepEqual(sys.getEscalations(), [{ ticketId: critical.data.id, priority: 'critical' }]);
  });

  it('3. Failure boundary: API stays available when Redis cache & worker are down, and worker reconciles on recovery', () => {
    const sys = createSupportSystem();
    sys.setCacheHealthy(false);
    sys.setWorkerHealthy(false);

    // Ticket creation still succeeds in Postgres (201)
    const created = sys.createTicket({ subject: 'Webhook timeout', priority: 'high' });
    assert.equal(created.status, 201);

    // Dashboard read bypasses down Redis cache and falls back to Postgres
    const summary = sys.getSlaSummary('high');
    assert.equal(summary.source, 'DB_BYPASS');
    assert.equal(summary.data.total, 1);

    // Worker recovers and reconciles unassigned open ticket from Postgres
    sys.setWorkerHealthy(true);
    const recovery = sys.runWorkerTick(['agent-a', 'agent-b']);
    assert.equal(recovery.processed, 1);
    assert.equal(sys.getTicket(created.data.id).status, 'in_progress');
  });
});
