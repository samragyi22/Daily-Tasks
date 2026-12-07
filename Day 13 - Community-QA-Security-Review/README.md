# Community Q&A Platform — Security Review & Threat Model

Security review, threat model, and verified remediations for a **Community Q&A platform** (moderation, voting, and accepted answers).

## Quick Start

```bash
cd "Day 13 - Community-QA-Security-Review"
npm test
```

## Threat Model

### 5 Critical Assets
1. **Accepted Answer Integrity (`acceptedAnswerId`)**: High-trust signal pinned at the top of threads.
2. **Vote Tallies & Per-User Vote Ledger (`score`, `(userId, postId)`)**: Determines ranking and community trust.
3. **Moderation State & Audit Trail (`published | flagged | hidden`)**: Controls visibility of abusive or spam content.
4. **User Credentials, Signing Secrets & Reporter Identities (`passwordHash`, `QA_SESSION_SECRET`, `flaggedBy`)**: Protects accounts and prevents retaliation against members who flag abuse.
5. **User-Generated Q&A Bodies**: Question/answer text rendered to readers and moderators.

### 3 Threats & Mitigations

| # | Threat | Impact | Mitigation |
|---|---|---|---|
| 1 | **Broken Access Control (BOLA / Privilege Escalation)** | A member accepts their own answer on another user's question or hides a rival post. | Server-side ownership check (`question.authorId === user.id` for `/accept`) and role check (`user.role === 'moderator'` for `/hide`). |
| 2 | **Stored XSS / HTML Injection** | `<script>` or event-handler payloads in an answer execute in a moderator's browser when reviewing flagged posts. | Escape HTML entities (`escapeHtml`) on input/output, set `X-Content-Type-Options: nosniff`, and pair with a strict `Content-Security-Policy` in production. |
| 3 | **Sensitive-Data Exposure** | Public `GET /api/questions/:id` leaks `passwordHash`, internal `email`, or `flaggedBy` reporter IDs. | Explicit DTO projection (`toPublicQuestionDto`) strips user secrets and restricts `flaggedBy` to moderators only. |

## Security Checklist Review (`src/qaSecureApp.js`)

- **Injection**: Verified `escapeHtml` neutralizes `<script>` payloads (`&lt;script&gt;`).
- **Broken Access Control**: Reproduced vulnerability (`hardened: false`) where Bob could accept his own answer on Alice's question; verified fix (`hardened: true`) returns `403 FORBIDDEN_NOT_AUTHOR` and `403 FORBIDDEN_ROLE`.
- **Sensitive-Data Exposure**: Reproduced leak of `passwordHash` and `flaggedBy` in `hardened: false`; verified `hardened: true` strips both from public responses while allowing moderators to see `flaggedBy`.
- **Secrets Handling**: `loadRuntimeSecret()` reads `QA_SESSION_SECRET` from environment, generates an ephemeral random key in dev/test, fails fast in `NODE_ENV=production` if missing, and `.env` is gitignored.

## Trade-off Note

- **Strict HTML escaping vs. rich Markdown rendering**: Escaping all HTML entities (`escapeHtml`) eliminates Stored XSS with zero parser attack surface, at the trade-off of disabling raw HTML formatting. If rich formatting is needed later, render Markdown to an AST and pass output through an allowlist sanitizer (e.g., DOMPurify) plus a strict CSP.
- **Explicit DTO projection vs. returning DB records**: Maintaining `toPublicQuestionDto` adds a small mapping step per endpoint, but guarantees new internal columns (like `flaggedBy` or `passwordHash`) never leak accidentally.
