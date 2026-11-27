const assert = require('assert');
const http = require('http');
const app = require('../src/app');
const { resetBookings } = require('../src/data/store');

function request(server, method, path, body = undefined, headers = {}) {
  return new Promise((resolve, reject) => {
    const address = server.address();
    const payload =
      body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: address.port,
        path,
        method,
        headers: {
          ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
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
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

function futureIso(minutesFromNow) {
  return new Date(Date.now() + minutesFromNow * 60_000).toISOString();
}

async function run() {
  resetBookings();
  const server = app.listen(0);

  try {
    console.log('--- 1. List available coworking rooms ---');
    const roomsRes = await request(server, 'GET', '/api/rooms');
    assert.strictEqual(roomsRes.status, 200);
    assert.strictEqual(roomsRes.body.success, true);
    assert.ok(roomsRes.headers['x-request-id']);
    assert.strictEqual(roomsRes.body.data.length, 3);
    console.log('PASS: 200 OK, rooms =', roomsRes.body.data.map((r) => r.id).join(', '));

    console.log('\n--- 2. Valid booking request (custom X-Request-Id echoed) ---');
    const slot1Start = futureIso(60);
    const slot1End = futureIso(120);
    const validRes = await request(
      server,
      'POST',
      '/api/bookings',
      {
        roomId: 'room-pod-a',
        memberId: 'mem-101',
        title: 'API Design Sync',
        attendees: 2,
        startTime: slot1Start,
        endTime: slot1End,
      },
      { 'X-Request-Id': 'demo-req-001' }
    );
    assert.strictEqual(validRes.status, 201);
    assert.strictEqual(validRes.headers['x-request-id'], 'demo-req-001');
    assert.strictEqual(validRes.body.requestId, 'demo-req-001');
    const bookingId = validRes.body.data.id;
    console.log('PASS: 201 Created, bookingId =', bookingId);

    console.log('\n--- 3. Back-to-back booking (starts exactly when previous ends) ---');
    const backToBackRes = await request(server, 'POST', '/api/bookings', {
      roomId: 'room-pod-a',
      memberId: 'mem-102',
      title: '1:1 Mentoring',
      attendees: 2,
      startTime: slot1End,
      endTime: futureIso(180),
    });
    assert.strictEqual(backToBackRes.status, 201);
    console.log('PASS: 201 Created (back-to-back allowed)');

    console.log('\n--- 4. Invalid request: multiple validation failures ---');
    const invalidRes = await request(server, 'POST', '/api/bookings', {
      roomId: '',
      memberId: 'mem-103',
      title: 'Hi',
      attendees: 0,
      startTime: futureIso(120),
      endTime: futureIso(60),
    });
    assert.strictEqual(invalidRes.status, 400);
    assert.strictEqual(invalidRes.body.error.code, 'VALIDATION_ERROR');
    assert.strictEqual(invalidRes.body.error.details.length, 4);
    console.log('PASS: 400 VALIDATION_ERROR,', invalidRes.body.error.details.length, 'field errors');

    console.log('\n--- 5. Invalid request: capacity exceeded ---');
    const capRes = await request(server, 'POST', '/api/bookings', {
      roomId: 'room-pod-a',
      memberId: 'mem-104',
      title: 'All Hands',
      attendees: 5,
      startTime: futureIso(240),
      endTime: futureIso(300),
    });
    assert.strictEqual(capRes.status, 400);
    assert.strictEqual(capRes.body.error.code, 'VALIDATION_ERROR');
    console.log('PASS: 400 capacity exceeded ->', capRes.body.error.message);

    console.log('\n--- 6. Invalid request: overlapping booking (conflict) ---');
    const overlapRes = await request(server, 'POST', '/api/bookings', {
      roomId: 'room-pod-a',
      memberId: 'mem-105',
      title: 'Sprint Retro',
      attendees: 2,
      startTime: futureIso(90),
      endTime: futureIso(150),
    });
    assert.strictEqual(overlapRes.status, 409);
    assert.strictEqual(overlapRes.body.error.code, 'BOOKING_CONFLICT');
    assert.strictEqual(overlapRes.body.error.details.conflictingBookingId, bookingId);
    console.log('PASS: 409 BOOKING_CONFLICT ->', overlapRes.body.error.message);

    console.log('\n--- 7. Invalid request: unknown room ---');
    const missingRoomRes = await request(server, 'POST', '/api/bookings', {
      roomId: 'room-unknown',
      memberId: 'mem-106',
      title: 'Design Review',
      attendees: 2,
      startTime: futureIso(240),
      endTime: futureIso(300),
    });
    assert.strictEqual(missingRoomRes.status, 404);
    assert.strictEqual(missingRoomRes.body.error.code, 'ROOM_NOT_FOUND');
    console.log('PASS: 404 ROOM_NOT_FOUND');

    console.log('\n--- 8. Invalid request: malformed JSON ---');
    const badJsonRes = await request(server, 'POST', '/api/bookings', '{bad json');
    assert.strictEqual(badJsonRes.status, 400);
    assert.strictEqual(badJsonRes.body.error.code, 'INVALID_JSON');
    console.log('PASS: 400 INVALID_JSON');

    console.log('\n--- 9. Cancel booking and re-book freed slot ---');
    const delRes = await request(server, 'DELETE', `/api/bookings/${bookingId}`);
    assert.strictEqual(delRes.status, 200);
    const rebookRes = await request(server, 'POST', '/api/bookings', {
      roomId: 'room-pod-a',
      memberId: 'mem-107',
      title: 'Rebooked Session',
      attendees: 2,
      startTime: slot1Start,
      endTime: slot1End,
    });
    assert.strictEqual(rebookRes.status, 201);
    console.log('PASS: 200 DELETE then 201 re-book succeeded');

    console.log('\nAll 9 demo assertions passed!');
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error('Demo failed:', err);
  process.exit(1);
});
