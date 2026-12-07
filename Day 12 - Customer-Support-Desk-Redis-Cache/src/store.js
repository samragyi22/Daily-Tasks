const DB_LATENCY_MS = Number(process.env.DB_LATENCY_MS ?? 60);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createTicketStore() {
  let dbQueryCount = 0;
  let nextId = 4;

  const tickets = [
    {
      id: 1,
      subject: 'Checkout 502 in EU region',
      priority: 'critical',
      assignee: 'agent-maya',
      status: 'in_progress',
      slaDueAt: new Date(Date.now() + 25 * 60_000).toISOString(),
    },
    {
      id: 2,
      subject: 'SSO login redirect loop',
      priority: 'critical',
      assignee: null,
      status: 'open',
      slaDueAt: new Date(Date.now() - 10 * 60_000).toISOString(), // already breached
    },
    {
      id: 3,
      subject: 'CSV export timeout on large workspace',
      priority: 'high',
      assignee: 'agent-liam',
      status: 'in_progress',
      slaDueAt: new Date(Date.now() + 180 * 60_000).toISOString(),
    },
  ];

  async function getSlaSummary(priority = 'all') {
    // Simulate backing DB aggregation latency
    if (DB_LATENCY_MS > 0) {
      await sleep(DB_LATENCY_MS);
    }
    dbQueryCount += 1;

    const nowMs = Date.now();
    const filtered =
      priority === 'all' ? tickets : tickets.filter((t) => t.priority === priority);

    const active = filtered.filter((t) => t.status !== 'resolved');
    const breached = active.filter((t) => Date.parse(t.slaDueAt) < nowMs);
    const unassigned = active.filter((t) => !t.assignee);

    return {
      priority,
      totalActive: active.length,
      breachedSlaCount: breached.length,
      unassignedCount: unassigned.length,
      tickets: active.map((t) => ({
        ...t,
        slaBreached: Date.parse(t.slaDueAt) < nowMs,
      })),
      generatedAt: new Date(nowMs).toISOString(),
    };
  }

  function createTicket({ subject, priority = 'medium', assignee = null }) {
    const slaHours = { critical: 1, high: 4, medium: 24, low: 72 }[priority] ?? 24;
    const ticket = {
      id: nextId++,
      subject,
      priority,
      assignee,
      status: assignee ? 'in_progress' : 'open',
      slaDueAt: new Date(Date.now() + slaHours * 3600_000).toISOString(),
    };
    tickets.push(ticket);
    return ticket;
  }

  function assignTicket(id, assignee) {
    const ticket = tickets.find((t) => t.id === Number(id));
    if (!ticket) return null;
    ticket.assignee = assignee;
    if (ticket.status === 'open') ticket.status = 'in_progress';
    return ticket;
  }

  function resolveTicket(id) {
    const ticket = tickets.find((t) => t.id === Number(id));
    if (!ticket) return null;
    ticket.status = 'resolved';
    return ticket;
  }

  function getDbQueryCount() {
    return dbQueryCount;
  }

  return {
    getSlaSummary,
    createTicket,
    assignTicket,
    resolveTicket,
    getDbQueryCount,
  };
}

module.exports = { createTicketStore };
