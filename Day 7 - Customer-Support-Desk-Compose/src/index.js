const express = require('express');
const { pool, initSchema } = require('./db');

const app = express();
app.use(express.json());

const PORT = Number(process.env.PORT) || 3000;

const SLA_HOURS = {
  critical: Number(process.env.SLA_CRITICAL_HOURS) || 1,
  high: Number(process.env.SLA_HIGH_HOURS) || 4,
  medium: Number(process.env.SLA_MEDIUM_HOURS) || 24,
  low: Number(process.env.SLA_LOW_HOURS) || 72,
};

function formatTicket(row) {
  const nowMs = Date.now();
  const slaDueMs = new Date(row.sla_due_at).getTime();
  return {
    id: row.id,
    subject: row.subject,
    customerEmail: row.customer_email,
    priority: row.priority,
    assignee: row.assignee,
    status: row.status,
    slaDueAt: row.sla_due_at,
    slaBreached: row.status !== 'resolved' && nowMs > slaDueMs,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'degraded', db: 'disconnected', error: err.message });
  }
});

app.post('/api/tickets', async (req, res) => {
  const { subject, customerEmail, priority = 'medium', assignee = null } = req.body || {};

  if (typeof subject !== 'string' || !subject.trim() || typeof customerEmail !== 'string' || !customerEmail.includes('@')) {
    return res.status(400).json({
      error: 'subject and valid customerEmail are required',
    });
  }

  if (!Object.prototype.hasOwnProperty.call(SLA_HOURS, priority)) {
    return res.status(400).json({
      error: `priority must be one of: ${Object.keys(SLA_HOURS).join(', ')}`,
    });
  }

  const slaDueAt = new Date(Date.now() + SLA_HOURS[priority] * 3600_000).toISOString();
  const initialStatus = assignee ? 'in_progress' : 'open';

  const result = await pool.query(
    `INSERT INTO tickets (subject, customer_email, priority, assignee, status, sla_due_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [subject.trim(), customerEmail.trim(), priority, assignee, initialStatus, slaDueAt]
  );

  return res.status(201).json({ data: formatTicket(result.rows[0]) });
});

app.get('/api/tickets', async (_req, res) => {
  const result = await pool.query(`
    SELECT * FROM tickets
    ORDER BY
      CASE priority
        WHEN 'critical' THEN 1
        WHEN 'high' THEN 2
        WHEN 'medium' THEN 3
        ELSE 4
      END,
      sla_due_at ASC
  `);
  res.json({ data: result.rows.map(formatTicket) });
});

app.patch('/api/tickets/:id/assign', async (req, res) => {
  const { assignee } = req.body || {};
  if (typeof assignee !== 'string' || !assignee.trim()) {
    return res.status(400).json({ error: 'assignee must be a non-empty string' });
  }

  const result = await pool.query(
    `UPDATE tickets
     SET assignee = $1,
         status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END
     WHERE id = $2
     RETURNING *`,
    [assignee.trim(), req.params.id]
  );

  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'Ticket not found' });
  }

  return res.json({ data: formatTicket(result.rows[0]) });
});

app.patch('/api/tickets/:id/resolve', async (req, res) => {
  const result = await pool.query(
    `UPDATE tickets
     SET status = 'resolved', resolved_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [req.params.id]
  );

  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'Ticket not found' });
  }

  return res.json({ data: formatTicket(result.rows[0]) });
});

async function start() {
  await initSchema();
  app.listen(PORT, () => {
    console.log(`Customer Support Desk API listening on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start Customer Support Desk API:', err);
  process.exit(1);
});
