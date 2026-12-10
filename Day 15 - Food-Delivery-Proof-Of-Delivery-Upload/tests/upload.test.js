const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { createPodApp } = require('../src/podUploadApp');

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

function sendRequest(port, method, reqPath, { body = undefined, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const isJson = (res.headers['content-type'] || '').includes('application/json');
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: isJson && buf.length ? JSON.parse(buf.toString()) : buf,
          });
        });
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

describe('Food Delivery Proof-of-Delivery Upload & Storage', () => {
  let server;
  let port;
  let tempStorageDir;

  beforeEach(async () => {
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pod-storage-'));
    const app = createPodApp({ storageDir: tempStorageDir, maxUploadBytes: 1024 });
    server = app.server;
    server.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    port = server.address().port;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempStorageDir, { recursive: true, force: true });
  });

  it('1. Uploads valid PNG with non-user-controlled UUID name and allows authorized download', async () => {
    const uploadRes = await sendRequest(port, 'POST', '/api/orders/ord-101/proof-of-delivery', {
      body: VALID_PNG_BYTES,
      headers: {
        Authorization: 'Bearer courier-1-token',
        'Content-Type': 'image/png',
        'X-Filename': '../../etc/passwd.png', // ignored!
      },
    });

    assert.equal(uploadRes.status, 201);
    assert.equal(uploadRes.body.data.status, 'delivered');
    assert.match(uploadRes.body.data.storedKey, /^ord-101-[0-9a-f-]+\.png$/);
    assert.ok(!uploadRes.body.data.storedKey.includes('passwd'));

    // Customer who owns ord-101 can view the photo
    const custView = await sendRequest(port, 'GET', '/api/orders/ord-101/proof-of-delivery', {
      headers: { Authorization: 'Bearer cust-1-token' },
    });
    assert.equal(custView.status, 200);
    assert.equal(custView.headers['content-type'], 'image/png');
    assert.equal(custView.headers['x-content-type-options'], 'nosniff');
    assert.deepEqual(custView.body, VALID_PNG_BYTES);

    // Different customer is blocked with 403
    const otherCust = await sendRequest(port, 'GET', '/api/orders/ord-101/proof-of-delivery', {
      headers: { Authorization: 'Bearer cust-2-token' },
    });
    assert.equal(otherCust.status, 403);
    assert.equal(otherCust.body.error, 'FORBIDDEN_VIEWER');
  });

  it('2. Rejects spoofed file type (HTML disguised as image/jpeg) via magic-byte check', async () => {
    const spoofed = Buffer.from('<html><script>alert(1)</script></html>');
    const res = await sendRequest(port, 'POST', '/api/orders/ord-101/proof-of-delivery', {
      body: spoofed,
      headers: {
        Authorization: 'Bearer courier-1-token',
        'Content-Type': 'image/jpeg',
      },
    });

    assert.equal(res.status, 415);
    assert.equal(res.body.error, 'UNSUPPORTED_MEDIA_TYPE');
    assert.equal(fs.readdirSync(tempStorageDir).length, 0);
  });

  it('3. Rejects oversized upload (413), wrong courier (403), and wrong order state (409)', async () => {
    const oversized = Buffer.concat([VALID_PNG_BYTES, Buffer.alloc(2048, 0xaa)]);
    const sizeRes = await sendRequest(port, 'POST', '/api/orders/ord-101/proof-of-delivery', {
      body: oversized,
      headers: { Authorization: 'Bearer courier-1-token' },
    });
    assert.equal(sizeRes.status, 413);

    const wrongCourier = await sendRequest(port, 'POST', '/api/orders/ord-101/proof-of-delivery', {
      body: VALID_PNG_BYTES,
      headers: { Authorization: 'Bearer courier-2-token' },
    });
    assert.equal(wrongCourier.status, 403);
    assert.equal(wrongCourier.body.error, 'FORBIDDEN_COURIER');

    const wrongState = await sendRequest(port, 'POST', '/api/orders/ord-102/proof-of-delivery', {
      body: VALID_PNG_BYTES,
      headers: { Authorization: 'Bearer courier-1-token' },
    });
    assert.equal(wrongState.status, 409);
    assert.equal(wrongState.body.error, 'INVALID_ORDER_STATE');
  });
});
