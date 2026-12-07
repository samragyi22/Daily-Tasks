const assert = require('assert');
const http = require('http');
const { createApp } = require('../src/app');
const { buildSummaryKey, createCacheClient } = require('../src/cache');
const { createTicketStore } = require('../src/store');

function requestJson(port, method, path, body = undefined) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const startNs = process.hrtime.bigint();
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: payload ? { 'Content-Type': 'application/json' } : {},
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () => {
          const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
          resolve({
            status: res.statusCode,
            headers: res.headers,
            durationMs,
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

async function run() {
  const store = createTicketStore();
  const cache = await createCacheClient();
  assert.strictEqual(cache.isAvailable(), true, 'Redis must be running for benchmark verification');

  // Clear any previous test key
  await cache.invalidateKeys([buildSummaryKey('critical'), buildSummaryKey('all')]);

  const server = createApp({ store, cache }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const port = server.address().port;

  try {
    console.log('=== 1. Cold Request (Cache MISS -> hits DB) ===');
    const missRes = await requestJson(port, 'GET', '/api/tickets/sla-summary?priority=critical');
    assert.strictEqual(missRes.status, 200);
    assert.strictEqual(missRes.headers['x-cache'], 'MISS');
    assert.strictEqual(store.getDbQueryCount(), 1);
    console.log(
      `PASS: X-Cache=MISS | latency=${missRes.durationMs.toFixed(2)}ms | dbQueries=${store.getDbQueryCount()}`
    );

    console.log('\n=== 2. 10 Warm Requests (Cache HIT -> 0 extra DB queries) ===');
    const hitLatencies = [];
    for (let i = 0; i < 10; i++) {
      const hitRes = await requestJson(port, 'GET', '/api/tickets/sla-summary?priority=critical');
      assert.strictEqual(hitRes.status, 200);
      assert.strictEqual(hitRes.headers['x-cache'], 'HIT');
      hitLatencies.push(hitRes.durationMs);
    }
    assert.strictEqual(store.getDbQueryCount(), 1);
    const avgHitMs = hitLatencies.reduce((a, b) => a + b, 0) / hitLatencies.length;
    console.log(
      `PASS: 10/10 X-Cache=HIT | avgLatency=${avgHitMs.toFixed(2)}ms (vs ${missRes.durationMs.toFixed(2)}ms miss) | dbQueries=${store.getDbQueryCount()}`
    );

    console.log('\n=== 3. Mutation Invalidates Cache (assign ticket #2) ===');
    const assignRes = await requestJson(port, 'PATCH', '/api/tickets/2/assign', {
      assignee: 'agent-noah',
    });
    assert.strictEqual(assignRes.status, 200);

    const afterInvalidation = await requestJson(
      port,
      'GET',
      '/api/tickets/sla-summary?priority=critical'
    );
    assert.strictEqual(afterInvalidation.headers['x-cache'], 'MISS');
    assert.strictEqual(afterInvalidation.body.data.unassignedCount, 0);
    assert.strictEqual(store.getDbQueryCount(), 2);
    console.log(
      `PASS: Cache invalidated on PATCH /assign -> next GET was MISS with unassignedCount=0 (dbQueries=${store.getDbQueryCount()})`
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await cache.close();
  }

  console.log('\n=== 4. Failure Case: Redis unreachable -> Graceful DB Bypass ===');
  const deadCache = await createCacheClient('redis://127.0.0.1:6399');
  assert.strictEqual(deadCache.isAvailable(), false);
  const fallbackStore = createTicketStore();
  const fallbackServer = createApp({ store: fallbackStore, cache: deadCache }).listen(
    0,
    '127.0.0.1'
  );
  await new Promise((resolve) => fallbackServer.once('listening', resolve));

  try {
    const bypassRes = await requestJson(
      fallbackServer.address().port,
      'GET',
      '/api/tickets/sla-summary?priority=critical'
    );
    assert.strictEqual(bypassRes.status, 200);
    assert.strictEqual(bypassRes.headers['x-cache'], 'BYPASS');
    assert.strictEqual(fallbackStore.getDbQueryCount(), 1);
    console.log('PASS: Redis down -> 200 OK with X-Cache=BYPASS (graceful fallback to DB)');
  } finally {
    await new Promise((resolve) => fallbackServer.close(resolve));
  }
}

run().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
