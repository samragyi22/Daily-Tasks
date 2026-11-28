export const INITIAL_QUESTIONS = [
  {
    id: 'q-1',
    title: 'How should we handle idempotency keys in webhook retries?',
    body: 'Our payment webhook handler occasionally receives duplicate deliveries within 200ms. Should we deduplicate in Redis before enqueuing or rely on a unique constraint in Postgres?',
    author: 'alex_dev',
    tags: ['architecture', 'webhooks', 'postgres'],
    createdAt: '2h ago',
    score: 14,
    status: 'published',
    flagReason: null,
    acceptedAnswerId: 'a-101',
    answers: [
      {
        id: 'a-101',
        author: 'priya_sre',
        body: 'Use a Postgres unique constraint on (provider, event_id) inside the same transaction that records the side effect. Redis TTLs can expire or evict under memory pressure, whereas the DB constraint guarantees at-most-once processing.',
        createdAt: '1h ago',
        score: 19,
        status: 'published',
        flagReason: null,
      },
      {
        id: 'a-102',
        author: 'sam_backend',
        body: 'Redis SET NX EX is great as a fast first-pass filter to shed load, but pair it with an idempotent DB write as the source of truth.',
        createdAt: '45m ago',
        score: 7,
        status: 'published',
        flagReason: null,
      },
    ],
  },
  {
    id: 'q-2',
    title: 'Best practice for rate-limiting GraphQL queries by complexity?',
    body: 'Simple IP rate limiting blocks legitimate dashboard clients that batch queries. How do you score nested fields without hurting latency?',
    author: 'mira_api',
    tags: ['graphql', 'rate-limiting'],
    createdAt: '5h ago',
    score: 8,
    status: 'flagged',
    flagReason: 'Potential duplicate of #412',
    acceptedAnswerId: null,
    answers: [],
  },
  {
    id: 'q-3',
    title: 'Why does React StrictMode invoke state updaters twice in dev?',
    body: 'I noticed my reducer logs twice when clicking upvote in development mode. Is this expected or a bug in my event handler?',
    author: 'leo_ui',
    tags: ['react', 'state'],
    createdAt: '1d ago',
    score: 11,
    status: 'published',
    flagReason: null,
    acceptedAnswerId: null,
    answers: [
      {
        id: 'a-301',
        author: 'nina_fe',
        body: 'Yes, StrictMode intentionally double-invokes pure render and updater functions in development to surface accidental side effects. Keep state updaters pure and immutable.',
        createdAt: '20h ago',
        score: 15,
        status: 'published',
        flagReason: null,
      },
    ],
  },
];

/**
 * Simulates an async fetch for Q&A threads.
 * Supports forcing 'empty' or 'error' mode for state demonstration.
 */
export function fetchQuestionsMock({ mode = 'normal', delayMs = 250 } = {}) {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (mode === 'error') {
        reject(new Error('Failed to load community threads (HTTP 503). Please try again.'));
        return;
      }
      if (mode === 'empty') {
        resolve([]);
        return;
      }
      resolve(structuredClone(INITIAL_QUESTIONS));
    }, delayMs);
  });
}
