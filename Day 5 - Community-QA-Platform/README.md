# Community Q&A Platform — React State & Component Design

A React view for a **Community Q&A platform** supporting **voting**, **accepted answers**, and **content moderation**, built with reusable components and explicit `loading`, `empty`, and `error` states.

## Quick Start

```bash
cd "Day 5 - Community-QA-Platform"
npm install
npm test        # Run Vitest + React Testing Library suite
npm run dev     # Start local Vite dev server
npm run build   # Build production bundle
```

## Reusable Components

1. **`VoteControl`** (`src/components/VoteControl.jsx`)
   - Shared across both `QuestionCard` and `AnswerCard`.
   - Controlled component receiving `score`, `userVote` (`1 | -1 | 0`), `disabled`, and `onVote(direction)`.
2. **`ModerationBar`** (`src/components/ModerationBar.jsx`)
   - Shared across both `QuestionCard` and `AnswerCard`.
   - Displays `flagged` / `hidden` status badges and role-gated actions (`Flag` for members; `Hide post` / `Restore` for moderators).
3. **`QuestionCard`** (`src/components/QuestionCard.jsx`) & **`AnswerCard`** (`src/components/AnswerCard.jsx`)
   - Compose `VoteControl` and `ModerationBar` while keeping question-level (`Solved` pill, tag list, selection) and answer-level (`✓ Accepted Answer` badge, accept toggle) concerns separated.
4. **`StateBanner`** (`src/components/StateBanner.jsx`)
   - Renders `loading`, `empty`, and `error` states consistently with accessible ARIA roles (`status` / `alert`) and optional recovery actions (`Retry`, `Show all questions`).

## State Ownership

All shared domain and view state lives in `App` (`src/App.jsx`) and flows down via props:

- **`questions`**: Owned by `App` because voting, moderation, filtering, and accepting answers all mutate or derive from the same thread tree.
- **`userVotes`** (`{ [itemId]: 1 | -1 | 0 }`): Owned by `App` so a user's vote toggle state stays synchronized across list selection and re-renders.
- **`acceptedAnswerId` (on each question)**: Storing a single `acceptedAnswerId` on the parent question—rather than an `isAccepted` boolean on each answer—guarantees at most one accepted answer per question by construction.
- **`status` (`loading | ready | error`) & `errorMessage`**: Owned by `App` to coordinate the async fetch lifecycle and render `StateBanner` cleanly.
- **`filter` & `role`**: Owned by `App` for cross-component filtering (`All`, `Unanswered`, `Flagged / Hidden`) and role-based moderation UI (`Member` vs `Moderator`).

Child components (`VoteControl`, `ModerationBar`, `QuestionCard`, `AnswerCard`, `StateBanner`) are stateless/controlled, making them easy to reuse and test in isolation.

## Trade-offs

- **Lifted local state vs. external state/query library (Redux / TanStack Query):** Lifting state into `App` keeps dependencies minimal and data flow transparent for a focused Q&A view, at the cost of prop-drilling callbacks (`onVote`, `onModerate`) one level deep. If the app grew to include nested comment threads, user profiles, and optimistic server mutations with cache invalidation, moving server state to TanStack Query and auth/role state to React Context would be the next step.
- **Single `acceptedAnswerId` on the question vs. per-answer boolean:** Enforces the "one accepted answer per question" invariant without multi-item synchronization bugs, though hiding an accepted answer requires explicitly clearing `acceptedAnswerId` in the moderation handler.
