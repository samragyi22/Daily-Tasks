# Coworking Room Scheduler — GitHub Actions CI Pipeline

A GitHub Actions CI pipeline for a **Coworking Room Scheduler** (resource booking and overlap prevention) that installs dependencies, runs ESLint, and executes unit/overlap tests on every `push` or `pull_request` to `main`.

## Setup

```bash
cd "Day 8 - Coworking-Room-Scheduler-CI"
npm ci
npm run lint
npm test
```

Workflow definition: [`.github/workflows/day8-ci.yml`](../.github/workflows/day8-ci.yml)

## CI Pipeline Design & Decisions

1. **Triggers (`push` and `pull_request` on `main`)**:
   - Runs automatically on PRs targeting `main` and pushes to `main` so regressions are caught before code is merged.
2. **Deterministic Installs (`npm ci` + `actions/setup-node` cache)**:
   - Uses `npm ci` against `package-lock.json` for reproducible dependency resolution and caches `~/.npm` keyed by `Day 8 - Coworking-Room-Scheduler-CI/package-lock.json`.
3. **Fail-Fast Quality Gates (`npm run lint` -> `npm test`)**:
   - ESLint (`eslint.config.mjs`) catches syntax/style/unused-variable issues first.
   - `node --test` verifies coworking room booking rules: back-to-back slot allowance, partial overlap rejection (`BOOKING_CONFLICT`), cross-room isolation, capacity limits, and valid time ranges.

## Failing-Test Scenario & How CI Blocks Bad Changes

To demonstrate how the pipeline catches an overlap-prevention regression:

```bash
npm run test:fail-demo
```

This sets `SIMULATE_REGRESSION=true` in `src/scheduler.js`, which replaces the half-open interval overlap check (`existing.startMs < endMs && startMs < existing.endMs`) with a naive equality check (`existing.startMs === startMs`).

- **What fails**: The test `rejects partial overlapping reservations in the same room` fails with `AssertionError: Missing expected exception` because a `10:30–11:30` booking is wrongly permitted over an existing `10:00–11:00` booking.
- **How the pipeline blocks bad changes**:
  1. `node --test` exits with a non-zero exit code (`1`), causing the `Run unit & overlap tests` step in GitHub Actions to fail and mark the workflow run as **red (failed)**.
  2. With **Branch Protection** enabled on `main` (*Require status checks to pass before merging* -> `Lint & Test Coworking Scheduler`), GitHub disables the **Merge pull request** button until the failing test is fixed and the CI check passes.
