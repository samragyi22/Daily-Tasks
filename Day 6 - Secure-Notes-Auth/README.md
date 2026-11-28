# Secure Notes App — Authentication, Authorization & Encryption

An Express prototype implementing a **JWT login flow**, **password hashing**, **token expiry**, **protected routes**, **role & ownership checks**, and **AES-256-GCM encryption at rest** for a secure notes application.

## Setup

```bash
cd "Day 6 - Secure-Notes-Auth"
npm install
npm test     # Runs automated flow + edge-case assertions
npm start    # Starts server on http://localhost:3000
```

> **Secrets hygiene:** Copy `.env.example` to `.env` for local overrides. `.env` is listed in `.gitignore` and is never committed. In non-production mode, `src/config.js` generates ephemeral random keys at startup if env vars are unset; in production (`NODE_ENV=production`), missing `JWT_SECRET` or `NOTE_ENCRYPTION_KEY` fails fast.

## Compact Implementation Note

1. **Password Hashing (`src/auth/password.js`)**
   - Uses `bcryptjs` (`SALT_ROUNDS = 10`) so every password has a unique salt and slow key-derivation hash.
   - Public `POST /api/auth/register` always assigns `role: 'member'` (preventing privilege escalation via request body).
2. **JWT Login & Expiry (`src/auth/jwt.js`, `src/routes/auth.js`)**
   - `POST /api/auth/login` verifies credentials and signs an `HS256` JWT containing `{ sub, email, role }` with a short `15m` expiry (`JWT_EXPIRES_IN`).
3. **Protected Routes & Access Control (`src/middleware/auth.js`, `src/routes/notes.js`)**
   - `requireAuth` validates the `Authorization: Bearer <token>` header, distinguishes `TOKEN_EXPIRED` vs `INVALID_TOKEN`, and populates `req.user`.
   - **Ownership check (`GET /api/notes/:id`)**: Verifies `note.ownerId === req.user.id` before decrypting and returning note content (`403 FORBIDDEN_OWNERSHIP` otherwise).
   - **Role check (`GET /api/notes/admin/audit`, `DELETE /api/notes/:id`)**: `requireRole('admin')` restricts audit metadata to admins (without exposing decrypted note contents), while `DELETE` allows either the note owner or an admin.
4. **Encryption at Rest (`src/crypto/noteCipher.js`)**
   - Note bodies are encrypted with `aes-256-gcm` using a random 12-byte IV per note and an authentication tag (`authTag`) to detect ciphertext tampering.

## Edge Case Demonstrated (`tests/demo.js`)

- **Expired JWT (`401 TOKEN_EXPIRED`)**: Presenting a token whose `exp` claim is in the past is rejected by `requireAuth` with an explicit `TOKEN_EXPIRED` code so clients know to re-authenticate.
- Also verified: **Cross-user IDOR (`403 FORBIDDEN_OWNERSHIP`)**, **privilege boundary (`403 FORBIDDEN_ROLE`)**, and **tampered JWT signature (`401 INVALID_TOKEN`)**.

## Short Threat Note

- **JWT theft / XSS:** Storing bearer tokens in `localStorage` exposes them to XSS. In production, deliver tokens via `HttpOnly`, `Secure`, `SameSite=Strict` cookies or pair short-lived access tokens (`15m`) with rotating refresh tokens.
- **Stateless revocation gap:** A stolen valid JWT remains accepted until `exp`. Mitigate with short TTLs (`15m`), a token denylist/session version on password reset, and algorithm pinning (`algorithms: ['HS256']` to block `alg: none` attacks).
- **Server-side key vs. true E2EE:** Here the server encrypts notes at rest (`AES-256-GCM`) so database dumps don't leak plaintext, but an admin with server/key access could still decrypt data in memory. For true end-to-end encryption, derive the note key client-side from the user's passphrase/keypair so the server never sees plaintext.
