/**
 * Dual-tier authentication and scope isolation middleware for `/mcp` (ADR-002).
 *
 * Authorization tiers (fail-closed by default):
 *   1. Authenticated browser session (`gitstars.sid`) -> scope: 'full' (bound to req.user).
 *   2. `Authorization: Bearer <MCP_BEARER_TOKEN>`     -> scope: 'full' (resolved user).
 *   3. `Authorization: Bearer <API_BEARER_TOKEN>`     -> scope: 'tracking' (programmatic tracking only).
 *
 * Preserves ADR-001: `API_BEARER_TOKEN` never accesses personal GitHub Stars,
 * private notes, or starred tags even when presented to `/mcp`.
 */
const {
  extractBearerToken,
  timingSafeTokenMatch
} = require('./trackingAuth');

function isMcpReadOnly(env = process.env) {
  const raw = env && env.MCP_READ_ONLY;
  if (raw === undefined || raw === null) return false;
  const normalized = String(raw).trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

function getMcpAuthPosture(env = process.env) {
  return {
    mcpBearerConfigured: Boolean(String(env?.MCP_BEARER_TOKEN || '').trim()),
    trackingBearerConfigured: Boolean(String(env?.API_BEARER_TOKEN || '').trim()),
    readOnly: isMcpReadOnly(env)
  };
}

function defaultGetConfig() {
  return {
    mcpToken: process.env.MCP_BEARER_TOKEN,
    trackingToken: process.env.API_BEARER_TOKEN,
    readOnly: isMcpReadOnly(process.env)
  };
}

function createMcpAuthMiddleware(getConfig = defaultGetConfig) {
  return function ensureMcpAuth(req, res, next) {
    const config = getConfig() || {};
    const readOnly = Boolean(config.readOnly);

    if (typeof req.isAuthenticated === 'function' && req.isAuthenticated() && req.user) {
      req.mcpAuth = {
        authMode: 'session',
        scope: 'full',
        user: req.user,
        readOnly
      };
      return next();
    }

    const provided = extractBearerToken(req.headers && req.headers.authorization);
    if (provided) {
      const configuredMcp = String(config.mcpToken || '').trim();
      if (configuredMcp && timingSafeTokenMatch(configuredMcp, provided)) {
        req.mcpAuth = {
          authMode: 'mcp_bearer',
          scope: 'full',
          user: null,
          readOnly
        };
        return next();
      }

      const configuredTracking = String(config.trackingToken || '').trim();
      if (configuredTracking && timingSafeTokenMatch(configuredTracking, provided)) {
        req.mcpAuth = {
          authMode: 'tracking_bearer',
          scope: 'tracking',
          user: null,
          readOnly
        };
        return next();
      }
    }

    res.setHeader('WWW-Authenticate', 'Bearer realm="my-gitstars-mcp"');
    return res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: provide Authorization: Bearer <MCP_BEARER_TOKEN | API_BEARER_TOKEN> or an authenticated session cookie. See /llm.txt for setup.'
      },
      id: null
    });
  };
}

const ensureMcpAuth = createMcpAuthMiddleware();

module.exports = {
  ensureMcpAuth,
  createMcpAuthMiddleware,
  isMcpReadOnly,
  getMcpAuthPosture
};
