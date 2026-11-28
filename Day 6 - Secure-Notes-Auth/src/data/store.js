const crypto = require('crypto');

const users = [];
const notes = [];

function findUserByEmail(email) {
  return users.find((u) => u.email === email.toLowerCase()) || null;
}

function findUserById(id) {
  return users.find((u) => u.id === id) || null;
}

function createUser({ email, passwordHash, role = 'member' }) {
  const user = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    email: email.toLowerCase(),
    passwordHash,
    role,
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  return user;
}

function createNoteRecord({ ownerId, title, encryptedContent, iv, authTag }) {
  const note = {
    id: `note-${crypto.randomUUID().slice(0, 8)}`,
    ownerId,
    title,
    encryptedContent,
    iv,
    authTag,
    createdAt: new Date().toISOString(),
  };
  notes.push(note);
  return note;
}

function listNotesByOwner(ownerId) {
  return notes.filter((n) => n.ownerId === ownerId);
}

function listAllNoteMetadata() {
  return notes.map(({ id, ownerId, title, createdAt }) => ({
    id,
    ownerId,
    title,
    createdAt,
  }));
}

function findNoteById(noteId) {
  return notes.find((n) => n.id === noteId) || null;
}

function deleteNoteById(noteId) {
  const idx = notes.findIndex((n) => n.id === noteId);
  if (idx === -1) return null;
  const [removed] = notes.splice(idx, 1);
  return removed;
}

function resetStore() {
  users.length = 0;
  notes.length = 0;
}

module.exports = {
  findUserByEmail,
  findUserById,
  createUser,
  createNoteRecord,
  listNotesByOwner,
  listAllNoteMetadata,
  findNoteById,
  deleteNoteById,
  resetStore,
};
