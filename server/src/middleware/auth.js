const jwt = require('jsonwebtoken');
const knex = require('../db/knex');

module.exports = async function authMiddleware(req, res, next) {
  try {
    let authHeader = req.headers.authorization || '';
    // If no Authorization header, allow token to be passed in body (useful for sendBeacon/unload)
    if (!authHeader && req.body && req.body.token) {
      authHeader = `Bearer ${req.body.token}`;
    }
    if (!authHeader.startsWith('Bearer ')) return res.status(401).json({ error: 'Authorization required' });
    const token = authHeader.slice(7);
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ error: 'Invalid token' });
    }

    // Check revoked tokens table
    try {
      const hasTable = await knex.schema.hasTable('revoked_tokens');
      if (hasTable) {
        const revoked = await knex('revoked_tokens').where({ jti: decoded.jti }).first();
        if (revoked) return res.status(401).json({ error: 'Token has been revoked' });
      }
    } catch (e) {
      // best-effort: if DB check fails, allow (or you might prefer to deny)
      console.warn('Revoked tokens check failed:', e.message);
    }

    // Attach user info for downstream handlers
    req.user = { id: decoded.userId, uuid: decoded.uuid, jti: decoded.jti };
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'Auth error' });
  }
};
