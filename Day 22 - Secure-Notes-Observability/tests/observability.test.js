const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { createObservableNotesServer } = require('../src/observableNotesApp');

function requestJson(port, method, path, { body = undefined, token = undefined, requestId = undefined } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = {};
    if (payload) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    if (requestId) headers['X-Request-Id'] = requestId;

    const req = http.request(
      { hostname: '127.0.0.1', port, path, method, headers },
      (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: raw ? JSON.parse(raw) : null,
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Secure Notes App — Observability (Logs, 3 Metrics, Alert & Incident Diagnosis)', () => {
  let server;
  let port;
  let obs;
  let rotateEncryptionKeyForIncident;

  beforeEach(async () => {
    const app = createObservableNotesServer({ decryptAlertThreshold: 3 });
    server = app.server;
    obs = app.obs;
    rotateEncryptionKeyForIncident = app.rotateEncryptionKeyForIncident;
    server.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    port = server.address().port;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('1. Propagates correlation ID, tracks 3 metrics, and redacts sensitive content in logs', async () => {
    const createRes = await requestJson(port, 'POST', '/api/notes', {
      body: { title: 'API Keys', content: 'super-secret-plaintext-value' },
      token: 'alice-token',
      requestId: 'corr-create-001',
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.headers['x-request-id'], 'corr-create-001');

    // Edge case: even if note_created receives `content`, structured log redacts it
    const createdLog = obs.logs.find(
      (l) => l.event === 'note_created' && l.requestId === 'corr-create-001'
    );
    assert.equal(createdLog.content, '[REDACTED]');

    // Access denied metric increments on Bob's IDOR attempt
    const bobRead = await requestJson(port, 'GET', '/api/notes/note-1', {
      token: 'bob-token',
      requestId: 'corr-idor-002',
    });
    assert.equal(bobRead.status, 403);
    assert.equal(obs.metrics.notes_access_denied_total, 1);
    assert.ok(obs.metrics.notes_request_duration_ms.length >= 2);
  });

  it('2. Simulates uncoordinated key rotation incident, triggers alert, and traces via requestId', async () => {
    await requestJson(port, 'POST', '/api/notes', {
      body: { title: 'Backup Codes', content: 'code-1234' },
      token: 'alice-token',
      requestId: 'corr-setup-1',
    });

    // Incident: encryption key rotated without preserving old key IDs
    rotateEncryptionKeyForIncident();

    for (let i = 1; i <= 3; i++) {
      const failRes = await requestJson(port, 'GET', '/api/notes/note-1', {
        token: 'alice-token',
        requestId: `corr-inc-${i}`,
      });
      assert.equal(failRes.status, 500);
      assert.equal(failRes.body.error, 'DECRYPT_FAILED');
    }

    assert.equal(obs.metrics.notes_decrypt_failures_total, 3);
    assert.equal(obs.alerts.length, 1);
    assert.equal(obs.alerts[0].name, 'HighDecryptFailureRate');

    // Developer correlates alert -> requestId 'corr-inc-3' -> exact failure log
    const correlatedLogs = obs.logs.filter((l) => l.requestId === 'corr-inc-3');
    assert.ok(correlatedLogs.some((l) => l.event === 'note_decrypt_failed'));
    assert.ok(correlatedLogs.some((l) => l.event === 'alert_triggered'));
  });
});
