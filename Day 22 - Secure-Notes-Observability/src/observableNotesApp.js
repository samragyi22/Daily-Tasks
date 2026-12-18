const crypto = require('crypto');
const http = require('http');

const TOKENS = {
  'alice-token': { id: 'usr-alice', role: 'member' },
  'bob-token': { id: 'usr-bob', role: 'member' },
};

function createObservabilityRegistry({ decryptAlertThreshold = 3 } = {}) {
  const logs = [];
  const metrics = {
    notes_decrypt_failures_total: 0,
    notes_access_denied_total: 0,
    notes_request_duration_ms: [],
  };
  const alerts = [];

  function log(level, event, fields = {}) {
    // Redact any accidental sensitive fields before emitting structured JSON
    const sanitized = { ...fields };
    for (const secretKey of ['authorization', 'token', 'content', 'plaintext', 'encryptionKey']) {
      if (secretKey in sanitized) {
        sanitized[secretKey] = '[REDACTED]';
      }
    }

    const entry = {
      timestamp: new Date().toISOString(),
      level,
      event,
      service: 'secure-notes-api',
      ...sanitized,
    };
    logs.push(entry);
    return entry;
  }

  function recordDuration(route, statusCode, durationMs) {
    metrics.notes_request_duration_ms.push({
      route,
      statusCode,
      durationMs: Number(durationMs.toFixed(2)),
    });
  }

  function incrementAccessDenied(requestId, reason, noteId = null) {
    metrics.notes_access_denied_total += 1;
    log('WARN', 'access_denied', { requestId, reason, noteId });
  }

  function incrementDecryptFailure(requestId, noteId, errorCode) {
    metrics.notes_decrypt_failures_total += 1;
    log('ERROR', 'note_decrypt_failed', { requestId, noteId, errorCode });

    if (
      metrics.notes_decrypt_failures_total >= decryptAlertThreshold &&
      !alerts.some((a) => a.name === 'HighDecryptFailureRate')
    ) {
      const alert = {
        name: 'HighDecryptFailureRate',
        severity: 'critical',
        triggeredAt: new Date().toISOString(),
        requestId,
        count: metrics.notes_decrypt_failures_total,
        summary: `Decrypt failures reached ${metrics.notes_decrypt_failures_total} (possible key mismatch or ciphertext tampering)`,
      };
      alerts.push(alert);
      log('ERROR', 'alert_triggered', { requestId, alertName: alert.name, count: alert.count });
    }
  }

  return {
    logs,
    metrics,
    alerts,
    log,
    recordDuration,
    incrementAccessDenied,
    incrementDecryptFailure,
  };
}

function createObservableNotesServer({ decryptAlertThreshold = 3 } = {}) {
  const obs = createObservabilityRegistry({ decryptAlertThreshold });
  let activeKey = crypto.randomBytes(32);

  const notes = new Map();

  function encryptWithKey(plaintext, key) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return {
      ciphertext: encrypted.toString('base64'),
      iv: iv.toString('base64'),
      authTag: cipher.getAuthTag().toString('base64'),
    };
  }

  function decryptWithKey(note, key) {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(note.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(note.authTag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(note.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  }

  function sendJson(res, statusCode, requestId, body) {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json',
      'X-Request-Id': requestId,
    });
    res.end(JSON.stringify({ requestId, ...body }));
  }

  const server = http.createServer((req, res) => {
    const startNs = process.hrtime.bigint();
    const incomingId = req.headers['x-request-id'];
    const requestId =
      typeof incomingId === 'string' && incomingId.trim() ? incomingId.trim() : crypto.randomUUID();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      obs.recordDuration(`${req.method} ${req.url}`, res.statusCode, durationMs);
      obs.log('INFO', 'http_request_completed', {
        requestId,
        method: req.method,
        path: req.url,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      });
    });

    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : null;
    const user = token ? TOKENS[token] || null : null;

    if (!user) {
      obs.incrementAccessDenied(requestId, 'UNAUTHORIZED');
      return sendJson(res, 401, requestId, { error: 'UNAUTHORIZED' });
    }

    if (req.url === '/api/notes' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => {
        raw += c;
      });
      req.on('end', () => {
        const { title = 'Untitled', content = '' } = JSON.parse(raw || '{}');
        const encrypted = encryptWithKey(content, activeKey);
        const note = {
          id: `note-${notes.size + 1}`,
          ownerId: user.id,
          title,
          ...encrypted,
        };
        notes.set(note.id, note);
        // Log metadata only; content is redacted if accidentally passed
        obs.log('INFO', 'note_created', { requestId, noteId: note.id, ownerId: user.id, content });
        return sendJson(res, 201, requestId, { data: { id: note.id, title: note.title } });
      });
      return;
    }

    const match = req.url.match(/^\/api\/notes\/([^/]+)$/);
    if (match && req.method === 'GET') {
      const note = notes.get(match[1]);
      if (!note) {
        return sendJson(res, 404, requestId, { error: 'NOTE_NOT_FOUND' });
      }
      if (note.ownerId !== user.id) {
        obs.incrementAccessDenied(requestId, 'FORBIDDEN_OWNERSHIP', note.id);
        return sendJson(res, 403, requestId, { error: 'FORBIDDEN_OWNERSHIP' });
      }

      try {
        const plaintext = decryptWithKey(note, activeKey);
        obs.log('INFO', 'note_decrypted', { requestId, noteId: note.id, ownerId: user.id });
        return sendJson(res, 200, requestId, {
          data: { id: note.id, title: note.title, content: plaintext },
        });
      } catch (err) {
        obs.incrementDecryptFailure(requestId, note.id, err.code || 'AUTH_TAG_MISMATCH');
        return sendJson(res, 500, requestId, { error: 'DECRYPT_FAILED' });
      }
    }

    return sendJson(res, 404, requestId, { error: 'NOT_FOUND' });
  });

  function rotateEncryptionKeyForIncident() {
    activeKey = crypto.randomBytes(32);
  }

  return { server, obs, rotateEncryptionKeyForIncident };
}

module.exports = {
  createObservableNotesServer,
  createObservabilityRegistry,
};
