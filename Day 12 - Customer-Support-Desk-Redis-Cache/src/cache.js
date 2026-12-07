const { createClient } = require('redis');

const CACHE_TTL_SECONDS = Number(process.env.CACHE_TTL_SECONDS ?? 30);

function buildSummaryKey(priority = 'all') {
  return `support:sla-summary:v1:priority:${priority}`;
}

/**
 * Creates a Redis cache helper with fail-open (graceful degradation) behavior:
 * if Redis is unavailable, reads/invalidations return safely instead of crashing requests.
 */
async function createCacheClient(redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379') {
  const client = createClient({
    url: redisUrl,
    socket: {
      connectTimeout: 500,
      reconnectStrategy: false,
    },
  });

  let available = false;
  client.on('error', () => {
    available = false;
  });

  try {
    await client.connect();
    available = true;
  } catch {
    available = false;
  }

  async function getJson(key) {
    if (!available || !client.isOpen) return { hit: false, bypass: true, value: null };
    try {
      const raw = await client.get(key);
      if (!raw) return { hit: false, bypass: false, value: null };
      return { hit: true, bypass: false, value: JSON.parse(raw) };
    } catch {
      return { hit: false, bypass: true, value: null };
    }
  }

  async function setJson(key, value, ttlSeconds = CACHE_TTL_SECONDS) {
    if (!available || !client.isOpen) return false;
    try {
      await client.set(key, JSON.stringify(value), { EX: ttlSeconds });
      return true;
    } catch {
      return false;
    }
  }

  async function invalidateKeys(keys) {
    if (!available || !client.isOpen || keys.length === 0) return false;
    try {
      await client.del(keys);
      return true;
    } catch {
      return false;
    }
  }

  async function close() {
    if (client.isOpen) {
      await client.quit();
    }
  }

  return {
    isAvailable: () => available && client.isOpen,
    getJson,
    setJson,
    invalidateKeys,
    close,
  };
}

module.exports = {
  CACHE_TTL_SECONDS,
  buildSummaryKey,
  createCacheClient,
};
