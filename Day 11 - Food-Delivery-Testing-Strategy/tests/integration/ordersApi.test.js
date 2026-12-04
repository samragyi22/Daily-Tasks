const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { createApp } = require('../../src/app');

function requestJson(port, method, path, body = undefined) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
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
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Food Delivery Dashboard API — Route Integration Test', () => {
  let server;
  let port;

  beforeEach(async () => {
    server = createApp().listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    port = server.address().port;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('handles full order lifecycle, ETA polling, and rejects invalid transition with 422', async () => {
    // 1. Create order -> 201 Created
    const created = await requestJson(port, 'POST', '/api/orders', {
      customerId: 'cust-42',
      restaurantId: 'rest-07',
      prepMinutes: 15,
      distanceKm: 4,
      trafficMultiplier: 1.25,
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.status, 'pending');
    assert.equal(created.body.data.etaMinutes, 30); // 15 + 4*3*1.25 = 30

    const orderId = created.body.data.id;

    // 2. Progress through confirmed -> preparing -> out_for_delivery (capped ETA)
    const confirmed = await requestJson(port, 'PATCH', `/api/orders/${orderId}/status`, {
      status: 'confirmed',
    });
    assert.equal(confirmed.status, 200);

    const preparing = await requestJson(port, 'PATCH', `/api/orders/${orderId}/status`, {
      status: 'preparing',
    });
    assert.equal(preparing.status, 200);

    const dispatched = await requestJson(port, 'PATCH', `/api/orders/${orderId}/status`, {
      status: 'out_for_delivery',
      deliveryEtaMinutes: 12,
    });
    assert.equal(dispatched.status, 200);
    assert.equal(dispatched.body.data.etaMinutes, 12);

    // 3. Dashboard ETA polling reflects live status & updated ETA
    const etaPoll = await requestJson(port, 'GET', `/api/orders/${orderId}/eta`);
    assert.equal(etaPoll.status, 200);
    assert.equal(etaPoll.body.data.status, 'out_for_delivery');
    assert.equal(etaPoll.body.data.etaMinutes, 12);

    // 4. Attempting invalid cancellation after dispatch -> 422 INVALID_TRANSITION
    const invalidCancel = await requestJson(port, 'PATCH', `/api/orders/${orderId}/status`, {
      status: 'cancelled',
    });
    assert.equal(invalidCancel.status, 422);
    assert.equal(invalidCancel.body.error.code, 'INVALID_TRANSITION');
    assert.deepEqual(invalidCancel.body.error.details.allowedNextStatuses, ['delivered']);

    // 5. Complete delivery -> etaMinutes becomes 0
    const delivered = await requestJson(port, 'PATCH', `/api/orders/${orderId}/status`, {
      status: 'delivered',
    });
    assert.equal(delivered.status, 200);
    assert.equal(delivered.body.data.etaMinutes, 0);
  });
});
