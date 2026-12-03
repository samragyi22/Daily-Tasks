const assert = require('assert');
const dns = require('dns').promises;
const http = require('http');
const net = require('net');
const { createServer } = require('../src/server');

function sendHttp(port, method, path, headers = {}) {
  return new Promise((resolve, reject) => {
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
    req.end();
  });
}

function checkTcpHandshake(host, port) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const socket = net.createConnection({ host, port }, () => {
      const elapsedMs = Date.now() - start;
      socket.end();
      resolve(elapsedMs);
    });
    socket.on('error', reject);
  });
}

function listenAsync(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function run() {
  console.log('=== 1. DNS Resolution Check ===');
  const resolved = await dns.lookup('localhost');
  console.log(`DNS lookup('localhost') -> ${resolved.address} (IPv${resolved.family})`);

  console.log('\n=== 2. Reproduce Failure: Auth middleware before CORS OPTIONS preflight ===');
  const brokenServer = createServer({ simulateBrokenPreflightOrder: true });
  try {
    const brokenPort = await listenAsync(brokenServer);
    const tcpMs = await checkTcpHandshake('127.0.0.1', brokenPort);
    console.log(`TCP handshake to 127.0.0.1:${brokenPort} succeeded in ${tcpMs}ms`);

    // Browsers never attach Authorization on CORS preflight OPTIONS requests
    const brokenPreflight = await sendHttp(brokenPort, 'OPTIONS', '/api/notes/note-1', {
      Origin: 'https://notes.app.local',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'Authorization',
    });
    assert.strictEqual(brokenPreflight.status, 401);
    assert.strictEqual(brokenPreflight.headers['access-control-allow-origin'], undefined);
    console.log(
      `REPRODUCED FAILURE: OPTIONS preflight returned ${brokenPreflight.status} (${brokenPreflight.body.error}) without Access-Control-Allow-Origin`
    );
  } finally {
    brokenServer.close();
  }

  console.log('\n=== 3. Fixed Request Path: CORS Preflight -> Authenticated GET ===');
  const fixedServer = createServer({ simulateBrokenPreflightOrder: false });
  try {
    const fixedPort = await listenAsync(fixedServer);

    // 3a. Preflight passes with 204 + Vary: Origin
    const okPreflight = await sendHttp(fixedPort, 'OPTIONS', '/api/notes/note-1', {
      Origin: 'https://notes.app.local',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'Authorization',
    });
    assert.strictEqual(okPreflight.status, 204);
    assert.strictEqual(okPreflight.headers['access-control-allow-origin'], 'https://notes.app.local');
    assert.strictEqual(okPreflight.headers.vary, 'Origin');
    console.log('PASS: OPTIONS preflight -> 204 No Content (Allow-Origin + Vary: Origin)');

    // 3b. Actual GET by owner Alice -> 200 OK
    const aliceGet = await sendHttp(fixedPort, 'GET', '/api/notes/note-1', {
      Origin: 'https://notes.app.local',
      Authorization: 'Bearer alice-token',
    });
    assert.strictEqual(aliceGet.status, 200);
    assert.strictEqual(aliceGet.body.data.id, 'note-1');
    console.log('PASS: GET /api/notes/note-1 (Alice) -> 200 OK');

    // 3c. Non-owner Bob -> 403 FORBIDDEN_OWNERSHIP
    const bobGet = await sendHttp(fixedPort, 'GET', '/api/notes/note-1', {
      Origin: 'https://notes.app.local',
      Authorization: 'Bearer bob-token',
    });
    assert.strictEqual(bobGet.status, 403);
    assert.strictEqual(bobGet.body.error, 'FORBIDDEN_OWNERSHIP');
    console.log('PASS: GET /api/notes/note-1 (Bob) -> 403 FORBIDDEN_OWNERSHIP');

    // 3d. Edge case: Disallowed custom header on preflight -> 403 CORS_HEADER_DENIED
    const badHeaderPreflight = await sendHttp(fixedPort, 'OPTIONS', '/api/notes/note-1', {
      Origin: 'https://notes.app.local',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'Authorization, X-Raw-Encryption-Key',
    });
    assert.strictEqual(badHeaderPreflight.status, 403);
    assert.strictEqual(badHeaderPreflight.body.error, 'CORS_HEADER_DENIED');
    console.log('PASS: Edge case custom header preflight -> 403 CORS_HEADER_DENIED');

    // 3e. Disallowed Origin -> 403 CORS_ORIGIN_DENIED
    const badOrigin = await sendHttp(fixedPort, 'GET', '/api/notes/note-1', {
      Origin: 'https://evil.example',
      Authorization: 'Bearer alice-token',
    });
    assert.strictEqual(badOrigin.status, 403);
    assert.strictEqual(badOrigin.body.error, 'CORS_ORIGIN_DENIED');
    console.log('PASS: Disallowed origin -> 403 CORS_ORIGIN_DENIED');

    console.log('\nAll networking, CORS, and access-control checks passed!');
  } finally {
    fixedServer.close();
  }
}

run().catch((err) => {
  console.error('Debug script failed:', err);
  process.exit(1);
});
