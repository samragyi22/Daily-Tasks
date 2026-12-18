# Secure Notes App — Observability (Logs, Metrics, Correlation ID & Alert)

Observability design and implementation for the **Secure Notes App**, covering structured JSON logging with secret redaction, 3 key metrics, `X-Request-Id` correlation, and an automated decryption-failure alert.

## Quick Start

```bash
cd "Day 22 - Secure-Notes-Observability"
npm test
```

## Observability Design

1. **Structured JSON Logs (`src/observableNotesApp.js`)**
   - Every log line emits `{ timestamp, level, event, service, requestId, ... }`.
   - **Correlation ID**: Reads incoming `X-Request-Id` or generates a UUID v4, echoes it in the `X-Request-Id` response header and JSON body, and attaches it to every auth, decrypt, alert, and completion log.
2. **3 Key Metrics**
   - `notes_decrypt_failures_total`: Counter of AES-256-GCM decryption/auth-tag failures.
   - `notes_access_denied_total`: Counter of `401`/`403` auth and ownership rejections.
   - `notes_request_duration_ms`: Per-request latency samples tagged with route and status code.
3. **Alert Rule**
   - **`HighDecryptFailureRate` (critical)**: Fires when `notes_decrypt_failures_total >= 3`, indicating a bad key rotation or tampered ciphertext.

## How a Developer Diagnoses the Simulated Incident

- **Simulated Incident**: `activeKey` is rotated (`rotateEncryptionKeyForIncident()`) without keeping the previous key version for existing notes. `POST /api/notes` continues returning `201`, while `GET /api/notes/note-1` returns `500 DECRYPT_FAILED`.
- **Diagnosis Steps**:
  1. `HighDecryptFailureRate` alert fires with `requestId: "corr-inc-3"`.
  2. Developer filters structured logs by `requestId == "corr-inc-3"`, immediately seeing `event: "note_decrypt_failed"` on `note-1` alongside `http_request_completed` (`statusCode: 500`).
  3. Because `notes_access_denied_total` did not spike, the developer rules out an auth outage and isolates the root cause to key-version mismatch during decryption.

## Compact Implementation Note & Edge Case

- **Edge Case — Sensitive-Field Redaction in Logs**: Even if a developer accidentally passes `content`, `authorization`, `token`, or `encryptionKey` into `obs.log(...)`, the logger replaces those keys with `"[REDACTED]"` before emitting JSON, ensuring note plaintext never leaks into log aggregators.
