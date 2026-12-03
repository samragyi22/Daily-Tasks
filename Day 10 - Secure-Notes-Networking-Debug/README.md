# Secure Notes App — Networking & HTTP Debugging

An investigation and runnable reproduction of the browser-to-server request path for the **Secure Notes App** (`https://notes.app.local` calling `GET /api/notes/:id` with `Authorization: Bearer <JWT>`).

## Quick Start

```bash
cd "Day 10 - Secure-Notes-Networking-Debug"
npm test     # Runs DNS, TCP, CORS preflight, and access-control checks
npm start    # Starts local HTTP server on 127.0.0.1:3000
```

## Request Path: Browser to Server

1. **DNS (Domain Name System)**
   - The browser resolves `api.notes.example` to an IP address (`A` / `AAAA` record) via browser cache → OS resolver → recursive DNS resolver.
   - If DNS fails (`NXDOMAIN` or stale TTL after an IP rotation), the browser never opens a TCP socket (`ERR_NAME_NOT_RESOLVED`).
2. **TCP & TLS**
   - **TCP 3-way handshake** (`SYN` → `SYN-ACK` → `ACK`) establishes a reliable byte stream to port `443`.
   - **TLS 1.3 handshake** verifies the server's X.509 certificate chain and negotiates symmetric session keys via ECDHE. For a Secure Notes app, TLS is mandatory so `Authorization: Bearer <JWT>` and decrypted note payloads cannot be sniffed or tampered with in transit.
3. **CORS (Cross-Origin Resource Sharing)**
   - Because `https://notes.app.local` (frontend) and `https://api.notes.local` (API) differ in origin, the browser's Same-Origin Policy requires a **preflight `OPTIONS`** request before sending `GET` with an `Authorization` header.
   - The server must respond with `204 No Content`, an exact `Access-Control-Allow-Origin: https://notes.app.local` (never `*` for authenticated note endpoints), `Access-Control-Allow-Headers: Authorization, Content-Type`, and `Vary: Origin` so intermediate caches don't serve one origin's CORS headers to another.
4. **HTTP Status & Access Control**
   - `204 No Content`: Preflight approved.
   - `200 OK`: Authenticated owner fetches their note.
   - `401 Unauthorized`: Missing, expired, or invalid JWT.
   - `403 Forbidden`: Disallowed CORS origin/header, or authenticated user requesting another user's note (`FORBIDDEN_OWNERSHIP`).

## Reproduced Failure & Diagnosis

- **Symptom**: Browser `fetch('https://api.notes.local/api/notes/note-1', { headers: { Authorization: 'Bearer ...' } })` failed in the console with a CORS error (`No 'Access-Control-Allow-Origin' header`), even though `curl` with the same token returned `200 OK`.
- **Root Cause**: Authentication middleware ran **before** CORS/preflight handling. Because browsers intentionally omit `Authorization` headers on `OPTIONS` preflight requests, the server rejected `OPTIONS` with `401 UNAUTHORIZED` and never attached `Access-Control-Allow-Origin`.
- **Diagnosis & Fix**:
  1. Verified DNS (`dns.lookup`) and TCP handshake succeeded, isolating the issue to Layer 7 (HTTP).
  2. Inspected the `OPTIONS` preflight response (`401`, missing `Access-Control-Allow-Origin`).
  3. Moved CORS validation and `OPTIONS` preflight handling ahead of `authenticate()` in `src/server.js`.

## Compact Implementation Note & Edge Case

- **Implementation**: Zero-dependency Node `http` server (`src/server.js`) with an explicit `ALLOWED_ORIGINS` set, `Vary: Origin`, `OPTIONS` header allowlist validation, Bearer token authentication, and strict `note.ownerId === user.id` enforcement.
- **Edge Case Demonstrated (`scripts/debug-request-path.js`)**:
  - **Disallowed Custom Encryption Header on Preflight**: When a client sends `Access-Control-Request-Headers: Authorization, X-Raw-Encryption-Key` (e.g., an unapproved custom header), the preflight is rejected with `403 CORS_HEADER_DENIED` before any note data is requested—preventing unexpected headers from bypassing CORS policy.
