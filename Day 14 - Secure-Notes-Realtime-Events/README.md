# Secure Notes App — WebSockets & Realtime Events

A WebSocket implementation for **live encrypted note sync and instant access revocation** in the **Secure Notes App**, using `ws` and `node:test`.

## Quick Start

```bash
cd "Day 14 - Secure-Notes-Realtime-Events"
npm install
npm test
```

## Event Names & Payloads

| Direction | Event `type` | Payload Fields |
|---|---|---|
| Client → Server | `note.subscribe` | `{ type, noteId, lastSeenVersion? }` |
| Client → Server | `note.update` | `{ type, noteId, eventId, baseVersion, ciphertext, iv, authTag }` |
| Server → Client | `note.subscribed` | `{ type, noteId, currentVersion, replayEvents }` |
| Server → Client | `note.ack` | `{ type, eventId, noteId, version }` |
| Server → Client | `note.updated` | `{ type, eventId, noteId, version, ciphertext, iv, authTag, updatedBy, sentAt }` |
| Server → Client | `note.access_revoked` | `{ type, noteId, reason }` |
| Server → Client | `note.error` | `{ type, code, message }` (`FORBIDDEN`, `STALE_VERSION`, `DUPLICATE_EVENT`) |

*Security note*: Payloads carry only AES-256-GCM ciphertext (`ciphertext`, `iv`, `authTag`); the WebSocket relay never sees plaintext note content.

## Authorization, Reconnect & Stale/Duplicate Handling

- **Authorization**:
  - HTTP `upgrade` validates `Authorization: Bearer <token>` and rejects unauthenticated connections with `401 Unauthorized`.
  - Every `note.subscribe` and `note.update` verifies `ownerId === user.id || collaborators.has(user.id)` (`403` / `FORBIDDEN` otherwise).
  - `revokeAccess(noteId, userId)` immediately pushes `note.access_revoked` and removes the user's sockets from the subscription room.
- **Reconnect Behavior**:
  - Clients track `lastSeenVersion` per `noteId` and reconnect using exponential backoff with jitter (`min(1000 * 2^attempt, 30000) + random(0..250ms)`).
  - On reconnect, `note.subscribe` includes `lastSeenVersion` so the server replays missed `note.updated` events (`version > lastSeenVersion`) in `replayEvents`.
- **Stale & Duplicate Events**:
  - **Duplicate**: Each `note.update` includes an idempotency `eventId`. Re-deliveries return `DUPLICATE_EVENT` without incrementing `version` or re-broadcasting.
  - **Stale**: Optimistic concurrency checks `baseVersion === note.version`; concurrent outdated edits return `STALE_VERSION` instead of silently overwriting newer ciphertext.

## Compact Implementation Note & Edge Case

- **Implementation (`src/realtimeServer.js`)**: Attaches `WebSocketServer({ noServer: true })` to Node's `http` server so authentication happens cleanly during the `upgrade` handshake before any WebSocket frames are accepted.
- **Edge Cases Demonstrated (`tests/realtime.test.js`)**:
  - **Stale Concurrent Edit + Duplicate Retry**: Re-sending `evt-100` returns `DUPLICATE_EVENT` at `version: 2`, and sending an outdated `baseVersion: 1` returns `STALE_VERSION`, preserving the newer encrypted payload.
  - **Reconnect Catch-up & Instant Revocation**: Reconnecting with `lastSeenVersion: 1` replays `version: 2`, and revoking Bob's access emits `note.access_revoked` and blocks `version: 3` from reaching Bob.
