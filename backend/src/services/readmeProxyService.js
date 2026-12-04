/**
 * GitHub raw README proxy service with per-user 6-hour LRU cache, outbound proxy
 * support, stale fallback on upstream failure, and bounded character truncation.
 */
const axios = require('axios');
const TrackingService = require('./trackingService');
const { getProxyConfig } = require('../config/proxy');
const { normalizeRepoSlug } = require('../lib/releasePolicy');

const README_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const README_CACHE_MAX_SIZE = 500;
const GITHUB_TIMEOUT_MS = 10000;
const DEFAULT_README_MAX_CHARS = 12000;
const MAX_README_CHARS = 40000;

const proxyAgent = getProxyConfig();
const readmeClient = axios.create({
  timeout: GITHUB_TIMEOUT_MS,
  ...(proxyAgent ? { httpsAgent: proxyAgent, proxy: false } : {})
});

class ReadmeLruCache {
  constructor(maxSize, ttlMs) {
    this.maxSize = maxSize;
    this.ttlMs = ttlMs;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.content;
  }

  set(key, content) {
    if (this.store.has(key)) this.store.delete(key);
    while (this.store.size >= this.maxSize) {
      const oldest = this.store.keys().next().value;
      this.store.delete(oldest);
    }
    this.store.set(key, { content, expiresAt: Date.now() + this.ttlMs });
  }

  getStale(key) {
    const entry = this.store.get(key);
    return entry ? entry.content : undefined;
  }
}

const readmeCache = new ReadmeLruCache(README_CACHE_MAX_SIZE, README_CACHE_TTL_MS);

function createProxyError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function clampMaxChars(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_README_MAX_CHARS;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) return DEFAULT_README_MAX_CHARS;
  return Math.max(500, Math.min(MAX_README_CHARS, parsed));
}

function truncateReadme(text, maxChars) {
  if (typeof text !== 'string') return { text: null, truncated: false, totalChars: 0 };
  if (text.length <= maxChars) return { text, truncated: false, totalChars: text.length };
  return {
    text: `${text.slice(0, maxChars)}\n\n[truncated: showing ${maxChars} of ${text.length} characters]`,
    truncated: true,
    totalChars: text.length
  };
}

async function fetchRepoReadme(user, { owner, name, repoSlug, maxChars, refresh = false } = {}) {
  if (!user || !user.accessToken) {
    throw createProxyError(TrackingService.MISSING_OAUTH_ERROR, 503);
  }

  let resolvedOwner = owner;
  let resolvedName = name;
  if (!resolvedOwner || !resolvedName) {
    const parsed = normalizeRepoSlug(repoSlug);
    if (!parsed) {
      throw createProxyError('Provide a valid "repo" ("owner/name") or "repo_id"', 400);
    }
    resolvedOwner = parsed.owner;
    resolvedName = parsed.name;
  }

  const effectiveMaxChars = clampMaxChars(maxChars);
  const cacheKey = `${user.id}:${resolvedOwner.toLowerCase()}/${resolvedName.toLowerCase()}`;

  if (refresh !== true) {
    const cached = readmeCache.get(cacheKey);
    if (cached !== undefined) {
      const sliced = truncateReadme(cached, effectiveMaxChars);
      return {
        repo: `${resolvedOwner}/${resolvedName}`,
        content: sliced.text,
        total_chars: sliced.totalChars,
        truncated: sliced.truncated,
        from_cache: true,
        stale_fallback: false
      };
    }
  }

  try {
    const response = await readmeClient.get(
      `https://api.github.com/repos/${encodeURIComponent(resolvedOwner)}/${encodeURIComponent(resolvedName)}/readme`,
      {
        headers: {
          Authorization: `token ${user.accessToken}`,
          Accept: 'application/vnd.github.v3.raw',
          'User-Agent': 'my-gitstars'
        },
        responseType: 'text'
      }
    );

    const rawText = typeof response.data === 'string' ? response.data : String(response.data || '');
    readmeCache.set(cacheKey, rawText);
    const sliced = truncateReadme(rawText, effectiveMaxChars);
    return {
      repo: `${resolvedOwner}/${resolvedName}`,
      content: sliced.text,
      total_chars: sliced.totalChars,
      truncated: sliced.truncated,
      from_cache: false,
      stale_fallback: false
    };
  } catch (error) {
    const status = error.response?.status;
    const stale = readmeCache.getStale(cacheKey);
    if (stale !== undefined) {
      const sliced = truncateReadme(stale, effectiveMaxChars);
      return {
        repo: `${resolvedOwner}/${resolvedName}`,
        content: sliced.text,
        total_chars: sliced.totalChars,
        truncated: sliced.truncated,
        from_cache: true,
        stale_fallback: true
      };
    }
    if (status === 404) {
      throw createProxyError(`README not found for ${resolvedOwner}/${resolvedName}`, 404);
    }
    throw createProxyError(`Failed to fetch README for ${resolvedOwner}/${resolvedName} from GitHub`, 502);
  }
}

module.exports = { fetchRepoReadme };
