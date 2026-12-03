const http = require('http');

const ALLOWED_ORIGINS = new Set(['https://notes.app.local']);

const TOKENS = {
  'alice-token': { id: 'usr-alice', role: 'member' },
  'bob-token': { id: 'usr-bob', role: 'member' },
};

const NOTES = {
  'note-1': {
    id: 'note-1',
    ownerId: 'usr-alice',
    title: 'Recovery Keys',
    content: 'AES-256-GCM protected note for Alice',
  },
};

function sendJson(res, statusCode, body, extraHeaders = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    ...extraHeaders,
  });
  res.end(JSON.stringify(body));
}

/**
 * Creates the Secure Notes HTTP server.
 * When `simulateBrokenPreflightOrder` is true, auth runs before CORS preflight,
 * reproducing the classic 401-on-OPTIONS browser failure.
 */
function createServer({ simulateBrokenPreflightOrder = false } = {}) {
  return http.createServer((req, res) => {
    const origin = req.headers.origin;

    const applyCors = () => {
      if (!origin) return true; // Non-browser / same-origin CLI request
      res.setHeader('Vary', 'Origin');
      if (!ALLOWED_ORIGINS.has(origin)) {
        sendJson(res, 403, {
          error: 'CORS_ORIGIN_DENIED',
          message: `Origin '${origin}' is not in the Secure Notes allowlist`,
        });
        return false;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
      return true;
    };

    const authenticate = () => {
      const auth = req.headers.authorization || '';
      if (!auth.startsWith('Bearer ')) {
        sendJson(res, 401, {
          error: 'UNAUTHORIZED',
          message: 'Missing Bearer token',
        });
        return null;
      }
      const user = TOKENS[auth.slice('Bearer '.length).trim()];
      if (!user) {
        sendJson(res, 401, {
          error: 'INVALID_TOKEN',
          message: 'Token is invalid or expired',
        });
        return null;
      }
      return user;
    };

    if (simulateBrokenPreflightOrder) {
      // BUG: Auth runs before CORS preflight OPTIONS handling!
      const user = authenticate();
      if (!user) return;
      if (!applyCors()) return;
    } else {
      // CORRECT: Handle CORS & OPTIONS preflight before authentication
      if (!applyCors()) return;
      if (req.method === 'OPTIONS') {
        const reqHeaders = (req.headers['access-control-request-headers'] || '')
          .split(',')
          .map((h) => h.trim().toLowerCase())
          .filter(Boolean);
        const allowed = new Set(['authorization', 'content-type']);
        const disallowed = reqHeaders.filter((h) => !allowed.has(h));
        if (disallowed.length > 0) {
          return sendJson(res, 403, {
            error: 'CORS_HEADER_DENIED',
            message: `Requested header(s) not allowed: ${disallowed.join(', ')}`,
          });
        }
        res.writeHead(204);
        return res.end();
      }
    }

    if (req.url === '/health' && req.method === 'GET') {
      return sendJson(res, 200, { status: 'ok' });
    }

    const user = authenticate();
    if (!user) return;

    const match = req.url.match(/^\/api\/notes\/([^/]+)$/);
    if (match && req.method === 'GET') {
      const note = NOTES[match[1]];
      if (!note) {
        return sendJson(res, 404, { error: 'NOTE_NOT_FOUND' });
      }
      if (note.ownerId !== user.id) {
        return sendJson(res, 403, {
          error: 'FORBIDDEN_OWNERSHIP',
          message: 'Only the note owner may access this encrypted note',
        });
      }
      return sendJson(res, 200, { data: note });
    }

    return sendJson(res, 404, { error: 'ROUTE_NOT_FOUND' });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, '127.0.0.1', () => {
    console.log(`Secure Notes server listening on http://127.0.0.1:${port}`);
  });
}

module.exports = { createServer };
