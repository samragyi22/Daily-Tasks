const express = require('express');
const { buildSummaryKey, CACHE_TTL_SECONDS } = require('./cache');

const VALID_PRIORITIES = new Set(['all', 'critical', 'high', 'medium', 'low']);

function createApp({ store, cache }) {
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      redis: cache.isAvailable() ? 'connected' : 'bypass',
      dbQueries: store.getDbQueryCount(),
    });
  });

  // Read-heavy endpoint: polled by support desk SLA dashboards & agent queues
  app.get('/api/tickets/sla-summary', async (req, res) => {
    const priority = String(req.query.priority || 'all').toLowerCase();
    if (!VALID_PRIORITIES.has(priority)) {
      return res.status(400).json({
        error: `priority must be one of: ${Array.from(VALID_PRIORITIES).join(', ')}`,
      });
    }

    const cacheKey = buildSummaryKey(priority);
    const cached = await cache.getJson(cacheKey);

    if (cached.hit) {
      res.setHeader('X-Cache', 'HIT');
      return res.json({
        cache: 'HIT',
        cacheKey,
        ttlSeconds: CACHE_TTL_SECONDS,
        data: cached.value,
      });
    }

    // Cache miss or Redis bypass -> query backing store
    const summary = await store.getSlaSummary(priority);
    if (!cached.bypass) {
      await cache.setJson(cacheKey, summary, CACHE_TTL_SECONDS);
    }

    res.setHeader('X-Cache', cached.bypass ? 'BYPASS' : 'MISS');
    return res.json({
      cache: cached.bypass ? 'BYPASS' : 'MISS',
      cacheKey,
      ttlSeconds: CACHE_TTL_SECONDS,
      data: summary,
    });
  });

  app.post('/api/tickets', async (req, res) => {
    const { subject, priority = 'medium', assignee = null } = req.body || {};
    if (typeof subject !== 'string' || !subject.trim()) {
      return res.status(400).json({ error: 'subject is required' });
    }
    const ticket = store.createTicket({ subject: subject.trim(), priority, assignee });

    await cache.invalidateKeys([buildSummaryKey('all'), buildSummaryKey(ticket.priority)]);
    return res.status(201).json({ data: ticket });
  });

  app.patch('/api/tickets/:id/assign', async (req, res) => {
    const { assignee } = req.body || {};
    if (typeof assignee !== 'string' || !assignee.trim()) {
      return res.status(400).json({ error: 'assignee is required' });
    }
    const ticket = store.assignTicket(req.params.id, assignee.trim());
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    await cache.invalidateKeys([buildSummaryKey('all'), buildSummaryKey(ticket.priority)]);
    return res.json({ data: ticket });
  });

  app.patch('/api/tickets/:id/resolve', async (req, res) => {
    const ticket = store.resolveTicket(req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    await cache.invalidateKeys([buildSummaryKey('all'), buildSummaryKey(ticket.priority)]);
    return res.json({ data: ticket });
  });

  return app;
}

module.exports = { createApp };
