const crypto = require('crypto');

function loadSecret(envVar, byteLength = 32) {
  const value = process.env[envVar];
  if (value && value.trim()) {
    return value.trim();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`Missing required environment variable: ${envVar}`);
  }
  // Ephemeral secret for local dev/tests only; never commit real secrets.
  return crypto.randomBytes(byteLength).toString('hex');
}

const jwtSecret = loadSecret('JWT_SECRET', 32);
const rawEncryptionKey = loadSecret('NOTE_ENCRYPTION_KEY', 32);
const noteEncryptionKey = crypto.createHash('sha256').update(rawEncryptionKey).digest();

module.exports = {
  port: Number(process.env.PORT) || 3000,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '15m',
  noteEncryptionKey,
};
