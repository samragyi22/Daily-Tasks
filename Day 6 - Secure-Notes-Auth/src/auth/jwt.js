const jwt = require('jsonwebtoken');
const config = require('../config');

function signAccessToken(user, expiresIn = config.jwtExpiresIn) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    config.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn,
    }
  );
}

function verifyAccessToken(token) {
  return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
}

module.exports = {
  signAccessToken,
  verifyAccessToken,
};
