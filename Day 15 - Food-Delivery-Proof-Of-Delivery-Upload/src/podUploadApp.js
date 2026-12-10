const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

const TOKENS = {
  'courier-1-token': { id: 'cour-1', role: 'courier' },
  'courier-2-token': { id: 'cour-2', role: 'courier' },
  'cust-1-token': { id: 'cust-1', role: 'customer' },
  'cust-2-token': { id: 'cust-2', role: 'customer' },
};

/**
 * Verifies real image format via magic bytes (never trusts client MIME or filename).
 */
function detectImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

function readBinaryBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        req.pause();
        const err = new Error(`File exceeds maximum size of ${maxBytes} bytes`);
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!aborted) resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function createPodApp({ storageDir, maxUploadBytes = MAX_UPLOAD_BYTES } = {}) {
  const privateStorageDir = path.resolve(
    storageDir || path.join(__dirname, '..', 'storage', 'private-pod')
  );
  fs.mkdirSync(privateStorageDir, { recursive: true });

  const orders = new Map([
    [
      'ord-101',
      {
        id: 'ord-101',
        customerId: 'cust-1',
        courierId: 'cour-1',
        status: 'out_for_delivery',
        podFile: null,
      },
    ],
    [
      'ord-102',
      {
        id: 'ord-102',
        customerId: 'cust-1',
        courierId: 'cour-1',
        status: 'preparing',
        podFile: null,
      },
    ],
  ]);

  function authenticate(req) {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : null;
    return token ? TOKENS[token] || null : null;
  }

  const server = http.createServer(async (req, res) => {
    const user = authenticate(req);
    if (!user) {
      return sendJson(res, 401, { error: 'UNAUTHORIZED' });
    }

    const match = req.url.match(/^\/api\/orders\/([^/]+)\/proof-of-delivery$/);
    if (!match) {
      return sendJson(res, 404, { error: 'NOT_FOUND' });
    }

    const order = orders.get(match[1]);
    if (!order) {
      return sendJson(res, 404, { error: 'ORDER_NOT_FOUND' });
    }

    // POST: Courier uploads Proof-of-Delivery photo
    if (req.method === 'POST') {
      if (user.role !== 'courier' || order.courierId !== user.id) {
        return sendJson(res, 403, {
          error: 'FORBIDDEN_COURIER',
          message: 'Only the assigned courier can upload proof of delivery',
        });
      }

      if (order.status !== 'out_for_delivery') {
        return sendJson(res, 409, {
          error: 'INVALID_ORDER_STATE',
          message: `Cannot upload proof of delivery while order is '${order.status}'`,
        });
      }

      let buffer;
      try {
        buffer = await readBinaryBody(req, maxUploadBytes);
      } catch (err) {
        if (err.code === 'PAYLOAD_TOO_LARGE') {
          return sendJson(res, 413, { error: 'PAYLOAD_TOO_LARGE', message: err.message });
        }
        return sendJson(res, 400, { error: 'UPLOAD_STREAM_ERROR' });
      }

      if (buffer.length === 0) {
        return sendJson(res, 400, { error: 'EMPTY_FILE', message: 'Uploaded file is empty' });
      }

      const detected = detectImageType(buffer);
      if (!detected) {
        return sendJson(res, 415, {
          error: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'File content must be a valid JPEG, PNG, or WebP image',
        });
      }

      // Non-user-controlled storage key inside isolated private directory
      const storedKey = `${order.id}-${crypto.randomUUID()}.${detected.ext}`;
      const targetPath = path.join(privateStorageDir, storedKey);
      const tempPath = `${targetPath}.tmp`;

      try {
        await fs.promises.writeFile(tempPath, buffer, { mode: 0o600 });
        await fs.promises.rename(tempPath, targetPath);
      } catch {
        await fs.promises.unlink(tempPath).catch(() => {});
        return sendJson(res, 500, {
          error: 'STORAGE_WRITE_FAILED',
          message: 'Could not persist proof of delivery',
        });
      }

      order.podFile = {
        storedKey,
        mime: detected.mime,
        sizeBytes: buffer.length,
        uploadedAt: new Date().toISOString(),
      };
      order.status = 'delivered';

      return sendJson(res, 201, {
        data: {
          orderId: order.id,
          status: order.status,
          storedKey: order.podFile.storedKey,
          mime: order.podFile.mime,
          sizeBytes: order.podFile.sizeBytes,
        },
      });
    }

    // GET: Customer or assigned courier retrieves Proof-of-Delivery photo
    if (req.method === 'GET') {
      const isAllowedViewer = order.customerId === user.id || order.courierId === user.id;
      if (!isAllowedViewer) {
        return sendJson(res, 403, {
          error: 'FORBIDDEN_VIEWER',
          message: 'You do not have permission to view this proof of delivery',
        });
      }

      if (!order.podFile) {
        return sendJson(res, 404, { error: 'POD_NOT_FOUND' });
      }

      const safePath = path.join(privateStorageDir, path.basename(order.podFile.storedKey));
      const data = await fs.promises.readFile(safePath);
      res.writeHead(200, {
        'Content-Type': order.podFile.mime,
        'Content-Length': data.length,
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename="proof-${order.id}.${order.podFile.storedKey.split('.').pop()}"`,
      });
      return res.end(data);
    }

    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  });

  return { server, privateStorageDir, orders };
}

module.exports = {
  createPodApp,
  detectImageType,
};
