const crypto = require('crypto');

/**
 * Attaches a unique request ID to each incoming request, sets the X-Request-Id
 * response header, and logs request completion with latency.
 */
function requestContext(req, res, next) {
  const incomingId = req.get('x-request-id');
  const requestId = incomingId && incomingId.trim() ? incomingId.trim() : crypto.randomUUID();
  const startNs = process.hrtime.bigint();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
    console.log(
      `[${new Date().toISOString()}] requestId=${requestId} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${durationMs.toFixed(1)}ms)`
    );
  });

  next();
}

module.exports = requestContext;
