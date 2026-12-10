const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { createRealtimeServer } = require('../src/realtimeServer');

function connectWs(port, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function nextMessage(ws) {
  return new Promise((resolve) => {
    ws.once('message', (data) => resolve(JSON.parse(data.toString())));
  });
}

describe('Secure Notes Realtime Events (WebSockets)', () => {
  let server;
  let port;
  let revokeAccess;

  beforeEach(async () => {
    const rt = createRealtimeServer();
    server = rt.server;
    revokeAccess = rt.revokeAccess;
    server.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    port = server.address().port;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('1. Rejects unauthenticated WebSocket upgrade and unauthorized note subscription', async () => {
    await assert.rejects(() => connectWs(port, null), /401/);

    const eveWs = await connectWs(port, 'eve-token');
    const errPromise = nextMessage(eveWs);
    eveWs.send(JSON.stringify({ type: 'note.subscribe', noteId: 'note-1' }));
    const errMsg = await errPromise;

    assert.equal(errMsg.type, 'note.error');
    assert.equal(errMsg.code, 'FORBIDDEN');
    eveWs.close();
  });

  it('2. Broadcasts encrypted note.updated and rejects duplicate & stale events', async () => {
    const aliceWs = await connectWs(port, 'alice-token');
    const bobWs = await connectWs(port, 'bob-token');

    const aSub = nextMessage(aliceWs);
    aliceWs.send(JSON.stringify({ type: 'note.subscribe', noteId: 'note-1' }));
    assert.equal((await aSub).type, 'note.subscribed');

    const bSub = nextMessage(bobWs);
    bobWs.send(JSON.stringify({ type: 'note.subscribe', noteId: 'note-1' }));
    assert.equal((await bSub).type, 'note.subscribed');

    // Alice publishes encrypted update (version 1 -> 2)
    const aAck = nextMessage(aliceWs);
    const bUpdate = nextMessage(bobWs);
    aliceWs.send(
      JSON.stringify({
        type: 'note.update',
        noteId: 'note-1',
        eventId: 'evt-100',
        baseVersion: 1,
        ciphertext: 'aes-gcm-v2-payload',
        iv: 'iv-002',
        authTag: 'tag-002',
      })
    );

    assert.equal((await aAck).version, 2);
    const receivedByBob = await bUpdate;
    assert.equal(receivedByBob.type, 'note.updated');
    assert.equal(receivedByBob.version, 2);
    assert.equal(receivedByBob.ciphertext, 'aes-gcm-v2-payload');

    // Edge Case A: Duplicate eventId rejected without bumping version
    const dupErr = nextMessage(aliceWs);
    aliceWs.send(
      JSON.stringify({
        type: 'note.update',
        noteId: 'note-1',
        eventId: 'evt-100',
        baseVersion: 2,
        ciphertext: 'aes-gcm-v2-payload',
        iv: 'iv-002',
        authTag: 'tag-002',
      })
    );
    const dupMsg = await dupErr;
    assert.equal(dupMsg.code, 'DUPLICATE_EVENT');
    assert.equal(dupMsg.currentVersion, 2);

    // Edge Case B: Stale baseVersion (1 instead of 2) rejected
    const staleErr = nextMessage(bobWs);
    bobWs.send(
      JSON.stringify({
        type: 'note.update',
        noteId: 'note-1',
        eventId: 'evt-101',
        baseVersion: 1,
        ciphertext: 'stale-overwrite-attempt',
        iv: 'iv-003',
        authTag: 'tag-003',
      })
    );
    const staleMsg = await staleErr;
    assert.equal(staleMsg.code, 'STALE_VERSION');
    assert.equal(staleMsg.currentVersion, 2);

    aliceWs.close();
    bobWs.close();
  });

  it('3. Reconnect replays missed versions and instant revocation stops future updates', async () => {
    const aliceWs = await connectWs(port, 'alice-token');
    const aSub = nextMessage(aliceWs);
    aliceWs.send(JSON.stringify({ type: 'note.subscribe', noteId: 'note-1' }));
    await aSub;

    // Alice publishes version 2 while Bob is offline
    const aAck = nextMessage(aliceWs);
    aliceWs.send(
      JSON.stringify({
        type: 'note.update',
        noteId: 'note-1',
        eventId: 'evt-200',
        baseVersion: 1,
        ciphertext: 'aes-gcm-v2-offline-miss',
        iv: 'iv-200',
        authTag: 'tag-200',
      })
    );
    assert.equal((await aAck).version, 2);

    // Bob reconnects with lastSeenVersion: 1 and receives missed update in replayEvents
    const bobWs = await connectWs(port, 'bob-token');
    const bSub = nextMessage(bobWs);
    bobWs.send(JSON.stringify({ type: 'note.subscribe', noteId: 'note-1', lastSeenVersion: 1 }));
    const subPayload = await bSub;
    assert.equal(subPayload.currentVersion, 2);
    assert.equal(subPayload.replayEvents.length, 1);
    assert.equal(subPayload.replayEvents[0].version, 2);

    // Alice revokes Bob's access -> Bob receives note.access_revoked immediately
    const bRevoked = nextMessage(bobWs);
    revokeAccess('note-1', 'usr-bob');
    const revokedMsg = await bRevoked;
    assert.equal(revokedMsg.type, 'note.access_revoked');

    // Subsequent update from Alice is NOT delivered to Bob
    let bobReceivedAfterRevoke = false;
    bobWs.on('message', () => {
      bobReceivedAfterRevoke = true;
    });
    const aAck3 = nextMessage(aliceWs);
    aliceWs.send(
      JSON.stringify({
        type: 'note.update',
        noteId: 'note-1',
        eventId: 'evt-201',
        baseVersion: 2,
        ciphertext: 'aes-gcm-v3-secret',
        iv: 'iv-201',
        authTag: 'tag-201',
      })
    );
    assert.equal((await aAck3).version, 3);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(bobReceivedAfterRevoke, false);

    aliceWs.close();
    bobWs.close();
  });
});
