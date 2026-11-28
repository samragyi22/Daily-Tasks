const crypto = require('crypto');
const config = require('../config');

const ALGORITHM = 'aes-256-gcm';

/**
 * Encrypts note plaintext at rest using AES-256-GCM with a per-note random IV.
 */
function encryptNote(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, config.noteEncryptionKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedContent: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

/**
 * Decrypts note content only after ownership authorization succeeds.
 */
function decryptNote({ encryptedContent, iv, authTag }) {
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    config.noteEncryptionKey,
    Buffer.from(iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedContent, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

module.exports = {
  encryptNote,
  decryptNote,
};
