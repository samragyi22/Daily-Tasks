/**
 * Lightweight simulation of the Customer Support Desk system components:
 * - Postgres-like transactional ticket store (source of truth)
 * - Redis-like cache with fail-open bypass
 * - Priority-ordered async SLA & assignment worker with recovery
 */
function createSupportSystem() {
  const db = {
    tickets: new Map(),
    nextId: 1,
  };

  let cacheHealthy = true;
  let workerHealthy = true;
  const cache = new Map();
  const pendingJobs = [];
  const escalations = [];

  const SLA_MINUTES = { critical: 60, high: 240, medium: 1440, low: 4320 };

  function createTicket({ subject, priority = 'medium', nowMs = Date.now() }) {
    const id = db.nextId++;
    const ticket = {
      id,
      subject,
      priority,
      status: 'open',
      assignee: null,
      version: 1,
      slaDueAtMs: nowMs + (SLA_MINUTES[priority] ?? 1440) * 60_000,
    };
    db.tickets.set(id, ticket);

    // Invalidate cache if healthy
    if (cacheHealthy) {
      cache.delete(`sla-summary:${priority}`);
      cache.delete('sla-summary:all');
    }

    // Enqueue async assignment job (if worker is down, DB still has status='open' for reconciliation)
    if (workerHealthy) {
      pendingJobs.push({ ticketId: id, priority });
    }

    return { status: 201, data: { ...ticket } };
  }

  function claimTicketAtomic(ticketId, agentId, expectedVersion) {
    const ticket = db.tickets.get(ticketId);
    if (!ticket) return { status: 404, error: 'NOT_FOUND' };
    if (ticket.version !== expectedVersion || ticket.assignee !== null) {
      return { status: 409, error: 'ALREADY_ASSIGNED', assignee: ticket.assignee };
    }
    ticket.assignee = agentId;
    ticket.status = 'in_progress';
    ticket.version += 1;
    return { status: 200, data: { ...ticket } };
  }

  function getSlaSummary(priority = 'all', nowMs = Date.now()) {
    const key = `sla-summary:${priority}`;
    if (cacheHealthy && cache.has(key)) {
      return { source: 'CACHE_HIT', data: cache.get(key) };
    }

    const list = Array.from(db.tickets.values()).filter(
      (t) => priority === 'all' || t.priority === priority
    );
    const summary = {
      total: list.length,
      breached: list.filter((t) => t.status !== 'resolved' && nowMs > t.slaDueAtMs).length,
    };

    if (cacheHealthy) {
      cache.set(key, summary);
      return { source: 'DB_CACHE_POPULATED', data: summary };
    }
    return { source: 'DB_BYPASS', data: summary };
  }

  function runWorkerTick(agents = ['agent-1', 'agent-2'], nowMs = Date.now()) {
    if (!workerHealthy) return { processed: 0, skipped: true };

    // Priority queue: critical processed before low
    const rank = { critical: 1, high: 2, medium: 3, low: 4 };
    pendingJobs.sort((a, b) => rank[a.priority] - rank[b.priority]);

    const processedOrder = [];
    while (pendingJobs.length > 0) {
      const job = pendingJobs.shift();
      const ticket = db.tickets.get(job.ticketId);
      if (ticket && ticket.assignee === null) {
        const agent = agents[ticket.id % agents.length];
        claimTicketAtomic(ticket.id, agent, ticket.version);
        processedOrder.push(ticket.id);
      }
    }

    // Reconcile any tickets created while worker was down + check SLA breaches
    for (const ticket of db.tickets.values()) {
      if (ticket.status === 'open' && ticket.assignee === null) {
        const agent = agents[ticket.id % agents.length];
        claimTicketAtomic(ticket.id, agent, ticket.version);
        processedOrder.push(ticket.id);
      }
      if (ticket.status !== 'resolved' && nowMs > ticket.slaDueAtMs) {
        escalations.push({ ticketId: ticket.id, priority: ticket.priority });
      }
    }

    return { processed: processedOrder.length, processedOrder };
  }

  return {
    createTicket,
    claimTicketAtomic,
    getSlaSummary,
    runWorkerTick,
    setCacheHealthy: (v) => {
      cacheHealthy = v;
    },
    setWorkerHealthy: (v) => {
      workerHealthy = v;
    },
    getEscalations: () => [...escalations],
    getTicket: (id) => db.tickets.get(id),
  };
}

module.exports = { createSupportSystem };
