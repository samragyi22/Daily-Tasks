const http = require('http');
const { WebSocketServer } = require('ws');

const TOKENS = {
  'alice-token': { id: 'usr-alice', role: 'member' },
  'bob-token': { id: 'usr-bob', role: 'member' },
  'eve-token': { id: 'usr-eve', role: 'member' },
};

function createRealtimeServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ status: 'ok' }));
    }
    res.writeHead(404);
    return res.end();
  });

  const wss = new WebSocketServer({ noServer: true });

  // Encrypted note store: server stores only ciphertext + ACL + versioned event log
  const notes = new Map([
    [
      'note-1',
      {
        id: 'note-1',
        ownerId: 'usr-alice',
        collaborators: new Set(['usr-bob']),
        version: 1,
        ciphertext: 'initial-aes256gcm-ciphertext',
        iv: 'iv-001',
        authTag: 'tag-001',
        seenEventIds: new Set(),
        history: [],
      },
    ],
  ]);

  // noteId -> Set<WebSocket>
  const subscriptions = new Map();

  function isAuthorizedForNote(note, userId) {
    return note.ownerId === userId || note.collaborators.has(userId);
  }

  function sendEvent(ws, payload) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function sendError(ws, code, message, extra = {}) {
    sendEvent(ws, { type: 'note.error', code, message, ...extra });
  }

  function subscribeSocket(ws, noteId) {
    if (!subscriptions.has(noteId)) {
      subscriptions.set(noteId, new Set());
    }
    subscriptions.get(noteId).add(ws);
    ws.subscribedNotes.add(noteId);
  }

  function broadcastToNote(noteId, payload, excludeWs = null) {
    const subs = subscriptions.get(noteId);
    if (!subs) return;
    for (const client of subs) {
      if (client !== excludeWs) {
        sendEvent(client, payload);
      }
    }
  }

  function revokeAccess(noteId, targetUserId) {
    const note = notes.get(noteId);
    if (!note) return false;
    note.collaborators.delete(targetUserId);

    const subs = subscriptions.get(noteId);
    if (!subs) return true;

    for (const client of [...subs]) {
      if (client.user.id === targetUserId) {
        sendEvent(client, {
          type: 'note.access_revoked',
          noteId,
          reason: 'Access removed by note owner',
        });
        subs.delete(client);
        client.subscribedNotes.delete(noteId);
      }
    }
    return true;
  }

  server.on('upgrade', (req, socket, head) => {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : null;
    const user = token ? TOKENS[token] : null;

    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.user = user;
      ws.subscribedNotes = new Set();
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return sendError(ws, 'INVALID_JSON', 'Message must be valid JSON');
      }

      const note = notes.get(msg.noteId);
      if (!note) {
        return sendError(ws, 'NOTE_NOT_FOUND', `Note '${msg.noteId}' not found`);
      }

      if (!isAuthorizedForNote(note, ws.user.id)) {
        return sendError(ws, 'FORBIDDEN', 'You do not have access to this encrypted note');
      }

      if (msg.type === 'note.subscribe') {
        subscribeSocket(ws, note.id);
        const lastSeen = Number.isInteger(msg.lastSeenVersion) ? msg.lastSeenVersion : note.version;
        const replayEvents = note.history.filter((evt) => evt.version > lastSeen);
        return sendEvent(ws, {
          type: 'note.subscribed',
          noteId: note.id,
          currentVersion: note.version,
          replayEvents,
        });
      }

      if (msg.type === 'note.update') {
        const { eventId, baseVersion, ciphertext, iv, authTag } = msg;
        if (!eventId || typeof ciphertext !== 'string' || !iv || !authTag) {
          return sendError(ws, 'INVALID_PAYLOAD', 'eventId, ciphertext, iv, and authTag are required');
        }

        // 1. Duplicate event check (idempotency key)
        if (note.seenEventIds.has(eventId)) {
          return sendError(ws, 'DUPLICATE_EVENT', `Event '${eventId}' already processed`, {
            eventId,
            currentVersion: note.version,
          });
        }

        // 2. Stale event check (optimistic concurrency control)
        if (baseVersion !== note.version) {
          return sendError(
            ws,
            'STALE_VERSION',
            `Expected baseVersion ${note.version}, received ${baseVersion}`,
            { currentVersion: note.version, receivedBaseVersion: baseVersion }
          );
        }

        note.seenEventIds.add(eventId);
        note.version += 1;
        note.ciphertext = ciphertext;
        note.iv = iv;
        note.authTag = authTag;

        const updateEvent = {
          type: 'note.updated',
          eventId,
          noteId: note.id,
          version: note.version,
          ciphertext,
          iv,
          authTag,
          updatedBy: ws.user.id,
          sentAt: new Date().toISOString(),
        };
        note.history.push(updateEvent);

        sendEvent(ws, { type: 'note.ack', eventId, noteId: note.id, version: note.version });
        return broadcastToNote(note.id, updateEvent, ws);
      }

      return sendError(ws, 'UNKNOWN_EVENT', `Unsupported event type '${msg.type}'`);
    });

    ws.on('close', () => {
      for (const noteId of ws.subscribedNotes) {
        subscriptions.get(noteId)?.delete(ws);
      }
    });
  });

  return { server, wss, notes, revokeAccess };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const { server } = createRealtimeServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`Secure Notes WebSocket server listening on ws://127.0.0.1:${port}`);
  });
}

module.exports = { createRealtimeServer };
