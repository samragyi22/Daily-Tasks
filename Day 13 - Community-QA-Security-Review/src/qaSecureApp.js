const crypto = require('crypto');
const http = require('http');

function loadRuntimeSecret() {
  if (process.env.QA_SESSION_SECRET && process.env.QA_SESSION_SECRET.trim()) {
    return process.env.QA_SESSION_SECRET.trim();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('QA_SESSION_SECRET must be set in production');
  }
  return crypto.randomBytes(32).toString('hex');
}

function escapeHtml(input) {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createInitialData() {
  return {
    users: {
      'usr-alice': {
        id: 'usr-alice',
        handle: 'alice_dev',
        email: 'alice@internal.example',
        passwordHash: '$2b$10$redactedHashForAlice',
        role: 'member',
      },
      'usr-bob': {
        id: 'usr-bob',
        handle: 'bob_qa',
        email: 'bob@internal.example',
        passwordHash: '$2b$10$redactedHashForBob',
        role: 'member',
      },
      'usr-mod': {
        id: 'usr-mod',
        handle: 'mod_priya',
        email: 'priya@internal.example',
        passwordHash: '$2b$10$redactedHashForMod',
        role: 'moderator',
      },
    },
    questions: {
      'q-1': {
        id: 'q-1',
        authorId: 'usr-alice',
        title: 'How to prevent duplicate webhook processing?',
        body: 'Should we use Redis or Postgres unique constraints?',
        score: 12,
        status: 'flagged',
        flaggedBy: 'usr-bob',
        acceptedAnswerId: null,
        answers: [
          {
            id: 'a-101',
            authorId: 'usr-bob',
            body: 'Use a DB unique constraint.',
            score: 5,
            status: 'published',
          },
        ],
      },
    },
  };
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        return resolve(JSON.parse(raw));
      } catch (err) {
        return reject(err);
      }
    });
  });
}

function createQaServer({ hardened = true } = {}) {
  const runtimeSecret = loadRuntimeSecret();
  const db = createInitialData();

  // Simple HMAC token check for demo; secret is never hardcoded
  function signDemoToken(userId) {
    const sig = crypto.createHmac('sha256', runtimeSecret).update(userId).digest('hex');
    return `${userId}.${sig}`;
  }

  function authenticate(req) {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return null;
    const token = header.slice('Bearer '.length).trim();
    const [userId, sig] = token.split('.');
    if (!userId || !sig || !db.users[userId]) return null;
    const expected = crypto.createHmac('sha256', runtimeSecret).update(userId).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    return db.users[userId];
  }

  function toPublicQuestionDto(question, viewer) {
    if (!hardened) {
      // Vulnerable: leaks author record (email, passwordHash) and reporter ID (flaggedBy)
      return {
        ...question,
        author: db.users[question.authorId],
      };
    }

    const isModerator = viewer?.role === 'moderator';
    return {
      id: question.id,
      title: escapeHtml(question.title),
      body: escapeHtml(question.body),
      authorHandle: db.users[question.authorId].handle,
      score: question.score,
      status: question.status,
      ...(isModerator ? { flaggedBy: question.flaggedBy } : {}),
      acceptedAnswerId: question.acceptedAnswerId,
      answers: question.answers.map((a) => ({
        id: a.id,
        authorHandle: db.users[a.authorId].handle,
        body: escapeHtml(a.body),
        score: a.score,
        status: a.status,
      })),
    };
  }

  const server = http.createServer(async (req, res) => {
    const user = authenticate(req);

    if (req.url === '/api/questions/q-1' && req.method === 'GET') {
      return sendJson(res, 200, { data: toPublicQuestionDto(db.questions['q-1'], user) });
    }

    if (!user) {
      return sendJson(res, 401, { error: 'UNAUTHORIZED' });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'INVALID_JSON' });
    }

    // Create answer (Injection / Stored XSS check)
    if (req.url === '/api/questions/q-1/answers' && req.method === 'POST') {
      const answerText = typeof body.body === 'string' ? body.body.trim() : '';
      if (!answerText) return sendJson(res, 400, { error: 'EMPTY_BODY' });

      const answer = {
        id: `a-${db.questions['q-1'].answers.length + 101}`,
        authorId: user.id,
        body: hardened ? escapeHtml(answerText) : answerText,
        score: 0,
        status: 'published',
      };
      db.questions['q-1'].answers.push(answer);
      return sendJson(res, 201, { data: answer });
    }

    // Accept answer (Broken Access Control check: only question author may accept)
    if (req.url === '/api/questions/q-1/accept' && req.method === 'POST') {
      const question = db.questions['q-1'];
      if (hardened && question.authorId !== user.id) {
        return sendJson(res, 403, {
          error: 'FORBIDDEN_NOT_AUTHOR',
          message: 'Only the question author can mark an accepted answer',
        });
      }
      question.acceptedAnswerId = body.answerId;
      return sendJson(res, 200, { data: { acceptedAnswerId: question.acceptedAnswerId } });
    }

    // Moderation hide (Broken Access Control check: only moderator role may hide)
    if (req.url === '/api/questions/q-1/hide' && req.method === 'PATCH') {
      if (hardened && user.role !== 'moderator') {
        return sendJson(res, 403, {
          error: 'FORBIDDEN_ROLE',
          message: 'Moderator role required to hide posts',
        });
      }
      db.questions['q-1'].status = 'hidden';
      return sendJson(res, 200, { data: { status: 'hidden' } });
    }

    return sendJson(res, 404, { error: 'NOT_FOUND' });
  });

  return { server, signDemoToken };
}

module.exports = {
  createQaServer,
  escapeHtml,
  loadRuntimeSecret,
};
