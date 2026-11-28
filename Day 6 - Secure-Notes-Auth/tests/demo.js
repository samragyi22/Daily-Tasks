const assert = require('assert');
const http = require('http');
const app = require('../src/app');
const { hashPassword } = require('../src/auth/password');
const { signAccessToken } = require('../src/auth/jwt');
const { createUser, findNoteById, resetStore } = require('../src/data/store');

function request(server, method, path, body = undefined, token = undefined) {
  return new Promise((resolve, reject) => {
    const address = server.address();
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = {};
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: address.port,
        path,
        method,
        headers,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            body: raw ? JSON.parse(raw) : null,
          });
        });
      }
    );

    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

async function run() {
  resetStore();

  // Seed an admin user (never exposed via public /register)
  const adminHash = await hashPassword('AdminPass#2026');
  createUser({ email: 'admin@notes.local', passwordHash: adminHash, role: 'admin' });

  const server = app.listen(0);

  try {
    console.log('--- 1. Unauthenticated request to protected route ---');
    const unauthRes = await request(server, 'GET', '/api/notes');
    assert.strictEqual(unauthRes.status, 401);
    assert.strictEqual(unauthRes.body.error.code, 'MISSING_TOKEN');
    console.log('PASS: 401 MISSING_TOKEN');

    console.log('\n--- 2. Register & login Alice and Bob (bcrypt + JWT) ---');
    const regAlice = await request(server, 'POST', '/api/auth/register', {
      email: 'alice@notes.local',
      password: 'AliceSecretPassword1',
    });
    assert.strictEqual(regAlice.status, 201);
    assert.strictEqual(regAlice.body.data.role, 'member');

    const regBob = await request(server, 'POST', '/api/auth/register', {
      email: 'bob@notes.local',
      password: 'BobSecretPassword1',
    });
    assert.strictEqual(regBob.status, 201);

    const loginAlice = await request(server, 'POST', '/api/auth/login', {
      email: 'alice@notes.local',
      password: 'AliceSecretPassword1',
    });
    assert.strictEqual(loginAlice.status, 200);
    const aliceToken = loginAlice.body.data.accessToken;
    const aliceUser = loginAlice.body.data.user;

    const loginBob = await request(server, 'POST', '/api/auth/login', {
      email: 'bob@notes.local',
      password: 'BobSecretPassword1',
    });
    const bobToken = loginBob.body.data.accessToken;

    const loginAdmin = await request(server, 'POST', '/api/auth/login', {
      email: 'admin@notes.local',
      password: 'AdminPass#2026',
    });
    const adminToken = loginAdmin.body.data.accessToken;
    console.log('PASS: Registered & logged in Alice, Bob, and Admin');

    console.log('\n--- 3. Alice creates an encrypted note & reads it back ---');
    const plaintext = 'Recovery codes: 9182-7364-5501';
    const createNoteRes = await request(
      server,
      'POST',
      '/api/notes',
      { title: 'Vault Recovery', content: plaintext },
      aliceToken
    );
    assert.strictEqual(createNoteRes.status, 201);
    const noteId = createNoteRes.body.data.id;

    // Verify note is encrypted at rest in store
    const stored = findNoteById(noteId);
    assert.notStrictEqual(stored.encryptedContent, plaintext);
    assert.ok(stored.iv && stored.authTag);

    const getAliceNote = await request(server, 'GET', `/api/notes/${noteId}`, undefined, aliceToken);
    assert.strictEqual(getAliceNote.status, 200);
    assert.strictEqual(getAliceNote.body.data.content, plaintext);
    console.log('PASS: Note encrypted at rest (AES-256-GCM) and decrypted for owner');

    console.log('\n--- 4. Edge Case: Expired JWT rejected ---');
    const expiredToken = signAccessToken(aliceUser, '-5s');
    const expiredRes = await request(server, 'GET', `/api/notes/${noteId}`, undefined, expiredToken);
    assert.strictEqual(expiredRes.status, 401);
    assert.strictEqual(expiredRes.body.error.code, 'TOKEN_EXPIRED');
    console.log('PASS: 401 TOKEN_EXPIRED for expired JWT');

    console.log('\n--- 5. Edge Case: Cross-user ownership check (IDOR blocked) ---');
    const bobReadRes = await request(server, 'GET', `/api/notes/${noteId}`, undefined, bobToken);
    assert.strictEqual(bobReadRes.status, 403);
    assert.strictEqual(bobReadRes.body.error.code, 'FORBIDDEN_OWNERSHIP');
    console.log('PASS: 403 FORBIDDEN_OWNERSHIP when Bob requests Alice note');

    console.log('\n--- 6. Role check: Member blocked from admin audit, Admin allowed ---');
    const bobAuditRes = await request(server, 'GET', '/api/notes/admin/audit', undefined, bobToken);
    assert.strictEqual(bobAuditRes.status, 403);
    assert.strictEqual(bobAuditRes.body.error.code, 'FORBIDDEN_ROLE');

    const adminAuditRes = await request(server, 'GET', '/api/notes/admin/audit', undefined, adminToken);
    assert.strictEqual(adminAuditRes.status, 200);
    assert.strictEqual(adminAuditRes.body.data[0].content, undefined);
    console.log('PASS: 403 for member, 200 metadata-only audit for admin');

    console.log('\n--- 7. Edge Case: Tampered JWT rejected ---');
    const tamperedToken = `${aliceToken.slice(0, -4)}xxxx`;
    const tamperedRes = await request(server, 'GET', '/api/notes', undefined, tamperedToken);
    assert.strictEqual(tamperedRes.status, 401);
    assert.strictEqual(tamperedRes.body.error.code, 'INVALID_TOKEN');
    console.log('PASS: 401 INVALID_TOKEN for tampered signature');

    console.log('\n--- 8. Delete authorization: Bob blocked, Admin allowed ---');
    const bobDelRes = await request(server, 'DELETE', `/api/notes/${noteId}`, undefined, bobToken);
    assert.strictEqual(bobDelRes.status, 403);

    const adminDelRes = await request(server, 'DELETE', `/api/notes/${noteId}`, undefined, adminToken);
    assert.strictEqual(adminDelRes.status, 200);
    console.log('PASS: 403 for non-owner member, 200 for admin');

    console.log('\nAll 8 auth & edge-case assertions passed!');
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error('Demo failed:', err);
  process.exit(1);
});
