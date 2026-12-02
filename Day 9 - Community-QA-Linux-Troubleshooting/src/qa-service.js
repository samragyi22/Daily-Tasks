const fs = require('fs');
const http = require('http');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const LOG_FILE = process.env.LOG_FILE || '/var/log/community-qa/service.log';

function log(level, message) {
  const line = `[${new Date().toISOString()}] [${level}] ${message}\n`;
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, line);
  } catch (err) {
    process.stderr.write(`Failed to write log file: ${err.message}\n`);
  }
  process.stdout.write(line);
}

const sampleQuestions = [
  {
    id: 'q-1',
    title: 'How should we handle idempotency keys in webhook retries?',
    votes: 14,
    moderationStatus: 'published',
    acceptedAnswerId: 'a-101',
  },
];

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'community-qa' }));
    return;
  }

  if (req.url === '/api/questions') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: sampleQuestions }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.on('error', (err) => {
  log('ERROR', `Cannot bind Community Q&A service to port ${PORT}: ${err.code} (${err.message})`);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  log('INFO', `Community Q&A service listening on 0.0.0.0:${PORT}`);
});
