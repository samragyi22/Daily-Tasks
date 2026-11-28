const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { encryptNote, decryptNote } = require('../crypto/noteCipher');
const {
  createNoteRecord,
  listNotesByOwner,
  listAllNoteMetadata,
  findNoteById,
  deleteNoteById,
} = require('../data/store');

const router = express.Router();

// All note routes require a valid, non-expired JWT
router.use(requireAuth);

// Admin-only metadata audit route (cannot decrypt note contents)
router.get('/admin/audit', requireRole('admin'), (req, res) => {
  res.json({
    success: true,
    data: listAllNoteMetadata(),
  });
});

router.get('/', (req, res) => {
  const myNotes = listNotesByOwner(req.user.id).map((note) => ({
    id: note.id,
    title: note.title,
    createdAt: note.createdAt,
  }));

  res.json({
    success: true,
    data: myNotes,
  });
});

router.post('/', (req, res) => {
  const { title, content } = req.body || {};
  if (typeof title !== 'string' || !title.trim() || typeof content !== 'string' || !content.trim()) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_INPUT',
        message: 'title and content must be non-empty strings',
      },
    });
  }

  const encrypted = encryptNote(content);
  const note = createNoteRecord({
    ownerId: req.user.id,
    title: title.trim(),
    ...encrypted,
  });

  return res.status(201).json({
    success: true,
    data: {
      id: note.id,
      ownerId: note.ownerId,
      title: note.title,
      createdAt: note.createdAt,
    },
  });
});

// Strict ownership check: only the note owner can read & decrypt its content
router.get('/:id', (req, res) => {
  const note = findNoteById(req.params.id);
  if (!note) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOTE_NOT_FOUND', message: 'Note not found' },
    });
  }

  if (note.ownerId !== req.user.id) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'FORBIDDEN_OWNERSHIP',
        message: 'You do not have permission to access this note',
      },
    });
  }

  return res.json({
    success: true,
    data: {
      id: note.id,
      ownerId: note.ownerId,
      title: note.title,
      content: decryptNote(note),
      createdAt: note.createdAt,
    },
  });
});

// Ownership OR admin role check for deletion
router.delete('/:id', (req, res) => {
  const note = findNoteById(req.params.id);
  if (!note) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOTE_NOT_FOUND', message: 'Note not found' },
    });
  }

  const isOwner = note.ownerId === req.user.id;
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'FORBIDDEN',
        message: 'Only the note owner or an admin can delete this note',
      },
    });
  }

  deleteNoteById(note.id);
  return res.json({
    success: true,
    data: { deletedId: note.id },
  });
});

module.exports = router;
