/**
 * Shared MCP response formatters, error sanitization, and reference resolvers.
 */
const { TrackedRepo } = require('../models');
const TrackingService = require('../services/trackingService');
const { normalizeRepoSlug } = require('../lib/releasePolicy');

function toolJsonResult(data) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(data, null, 2)
      }
    ],
    structuredContent: data
  };
}

function sanitizeErrorMessage(error) {
  const raw = error && typeof error.message === 'string' && error.message.trim()
    ? error.message.trim()
    : 'Tool execution failed';
  // Strip any accidental bearer/token strings before surfacing an error to an agent.
  return raw
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/token\s+[A-Za-z0-9_-]{8,}/gi, 'token [REDACTED]')
    .slice(0, 600);
}

function toolErrorResult(error) {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: sanitizeErrorMessage(error)
      }
    ]
  };
}

function truncateText(text, maxChars) {
  if (typeof text !== 'string') return { text: null, truncated: false, totalChars: 0 };
  if (text.length <= maxChars) {
    return { text, truncated: false, totalChars: text.length };
  }
  return {
    text: `${text.slice(0, maxChars)}\n\n[truncated: showing ${maxChars} of ${text.length} characters]`,
    truncated: true,
    totalChars: text.length
  };
}

async function resolveTrackedRepoByRef({ id, repo } = {}) {
  if (id !== undefined && id !== null) {
    const parsedId = Number.parseInt(id, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      const err = new Error('id must be a positive integer');
      err.status = 400;
      throw err;
    }
    const row = await TrackedRepo.findByPk(parsedId);
    if (!row) {
      const err = new Error(`Tracked repository #${parsedId} not found`);
      err.status = 404;
      throw err;
    }
    return row;
  }

  if (typeof repo === 'string' && repo.trim()) {
    const normalized = normalizeRepoSlug(repo);
    if (!normalized) {
      const err = new Error(`Invalid repo "${repo}"; expected "owner/repo"`);
      err.status = 400;
      throw err;
    }
    const row = await TrackedRepo.findOne({ where: { repo: normalized.repo } });
    if (!row) {
      const err = new Error(`Tracked repository "${normalized.repo}" not found`);
      err.status = 404;
      throw err;
    }
    return row;
  }

  const err = new Error('Provide either "repo" ("owner/name") or "id"');
  err.status = 400;
  throw err;
}

async function resolveScopedUser(context) {
  if (context && context.user && context.user.id) {
    return context.user;
  }
  const resolver = context && typeof context.resolveUser === 'function'
    ? context.resolveUser
    : () => TrackingService.resolveTrackingUser();

  const resolved = await resolver();
  if (!resolved || !resolved.id) {
    const err = new Error(TrackingService.MISSING_OAUTH_ERROR);
    err.status = 503;
    throw err;
  }
  return resolved;
}

module.exports = {
  toolJsonResult,
  toolErrorResult,
  sanitizeErrorMessage,
  truncateText,
  resolveTrackedRepoByRef,
  resolveScopedUser
};
