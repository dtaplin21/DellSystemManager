const jwt = require('jsonwebtoken');
const config = require('../config/env');

function extractBearerToken(req) {
  const authorizationHeader = req.headers?.authorization;
  if (!authorizationHeader || typeof authorizationHeader !== 'string') {
    return null;
  }
  const match = authorizationHeader.match(/^Bearer\s+(\S.*)$/i);
  return match ? match[1].trim() : null;
}

function resolveJwtSecret() {
  return (
    (config.supabase && config.supabase.jwtSecret) ||
    (config.secrets && config.secrets.jwt) ||
    process.env.SUPABASE_JWT_SECRET ||
    process.env.JWT_SECRET ||
    null
  );
}

function attachRateLimitIdentity(req, _res, next) {
  if (req.user && req.user.id) {
    req.rateLimitUserId = req.user.id;
    return next();
  }

  const token = extractBearerToken(req);
  const secret = resolveJwtSecret();
  if (!token || !secret) {
    return next();
  }

  try {
    const payload = jwt.verify(token, secret);
    if (payload && typeof payload.sub === 'string' && payload.sub.trim()) {
      req.rateLimitUserId = payload.sub.trim();
    }
  } catch (_error) {
    // Unverified tokens stay on the IP bucket.
  }

  return next();
}

function rateLimitKey(req) {
  const userId = (req.user && req.user.id) || req.rateLimitUserId;
  if (userId) {
    return `user:${userId}`;
  }
  return `ip:${req.ip || req.connection?.remoteAddress || 'unknown'}`;
}

module.exports = {
  attachRateLimitIdentity,
  rateLimitKey,
};
