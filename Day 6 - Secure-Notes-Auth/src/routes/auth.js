const express = require('express');
const { hashPassword, verifyPassword } = require('../auth/password');
const { signAccessToken } = require('../auth/jwt');
const { findUserByEmail, createUser } = require('../data/store');

const router = express.Router();

router.post('/register', async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || !email.includes('@') || typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_INPUT',
        message: 'Valid email and password (min 8 characters) are required',
      },
    });
  }

  if (findUserByEmail(email)) {
    return res.status(409).json({
      success: false,
      error: {
        code: 'EMAIL_EXISTS',
        message: 'An account with this email already exists',
      },
    });
  }

  const passwordHash = await hashPassword(password);
  // Always assign lowest-privilege 'member' role on public registration
  const user = createUser({ email, passwordHash, role: 'member' });

  return res.status(201).json({
    success: true,
    data: {
      id: user.id,
      email: user.email,
      role: user.role,
    },
  });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_INPUT',
        message: 'email and password are required',
      },
    });
  }

  const user = findUserByEmail(email);
  const valid = user ? await verifyPassword(password, user.passwordHash) : false;

  if (!valid) {
    return res.status(401).json({
      success: false,
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      },
    });
  }

  const accessToken = signAccessToken(user);

  return res.json({
    success: true,
    data: {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: '15m',
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    },
  });
});

module.exports = router;
