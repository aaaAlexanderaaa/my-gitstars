/**
 * Authentication middleware scoped strictly to automation endpoints (`/api/tracking/*`).
 *
 * Accepts either:
 *   1. An existing authenticated browser session (`gitstars.sid` via Passport), or
 *   2. An `Authorization: Bearer <token>` header matching `API_BEARER_TOKEN` in constant time.
 *
 * When `API_BEARER_TOKEN` is unset or blank, Bearer authentication is disabled and
 * only authenticated browser sessions are accepted.
 */
const crypto = require('crypto');

function extractBearerToken(authorizationHeader) {
  if (typeof authorizationHeader !== 'string') return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  return match ? match[1] : null;
}

function timingSafeTokenMatch(expected, candidate) {
  if (!expected || !candidate) return false;
  // Compare fixed-length SHA-256 digests so timingSafeEqual never throws on
  // length mismatch and never leaks token length via early return.
  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const candidateHash = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  return crypto.timingSafeEqual(expectedHash, candidateHash);
}

function createTrackingAuthMiddleware(getExpectedToken = () => process.env.API_BEARER_TOKEN) {
  return function ensureTrackingAuth(req, res, next) {
    if (typeof req.isAuthenticated === 'function' && req.isAuthenticated() && req.user) {
      req.authMode = 'session';
      return next();
    }

    const configured = String(getExpectedToken() || '').trim();
    if (configured) {
      const provided = extractBearerToken(req.headers && req.headers.authorization);
      if (provided && timingSafeTokenMatch(configured, provided)) {
        req.authMode = 'bearer';
        return next();
      }
    }

    return res.status(401).json({ error: 'Unauthorized' });
  };
}

const ensureTrackingAuth = createTrackingAuthMiddleware();

module.exports = {
  ensureTrackingAuth,
  createTrackingAuthMiddleware,
  extractBearerToken,
  timingSafeTokenMatch
};
