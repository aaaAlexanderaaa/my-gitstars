/**
 * Read-only cooldown evaluation and bounded changelog queries for starred repositories.
 */
const { Repo, Release } = require('../models');
const ReleaseService = require('./releaseService');
const TrackingService = require('./trackingService');
const {
  evaluateReleaseStatus,
  getDefaultCooldownDays
} = require('../lib/releasePolicy');

const DEFAULT_RELEASE_LIMIT = 5;
const MAX_RELEASE_LIMIT = 30;
const DEFAULT_RELEASE_BODY_CHARS = 2000;
const MAX_RELEASE_BODY_CHARS = 12000;

function clampInt(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function truncateBody(text, maxChars) {
  if (typeof text !== 'string') return { text: null, truncated: false };
  if (text.length <= maxChars) return { text, truncated: false };
  return {
    text: `${text.slice(0, maxChars)}\n\n[truncated: showing ${maxChars} of ${text.length} characters]`,
    truncated: true
  };
}

async function listStarReleaseEvaluations(userId, options = {}) {
  const cooldownDays = options.cooldownDays !== undefined
    ? options.cooldownDays
    : getDefaultCooldownDays();
  const updatesOnly = options.updatesOnly === true;
  const includeCooldown = options.includeCooldown === true;
  const limit = clampInt(options.limit, 50, 1, 200);
  const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());

  const repos = await Repo.findAll({
    where: { UserId: userId, isFollowed: true },
    attributes: ['id', 'fullName', 'currentlyUsedVersion', 'hasReleases', 'releasesLastFetched', 'releasesFetchError'],
    include: [{
      model: Release,
      required: false,
      attributes: ['tagName', 'publishedAt', 'isPrerelease', 'isDraft']
    }],
    order: [['fullName', 'ASC']]
  });

  const evaluated = [];
  const summary = {
    total: 0,
    upgrade_available: 0,
    cooldown: 0,
    up_to_date: 0,
    latest_tag_risk: 0,
    unknown: 0
  };

  for (const repo of repos) {
    if (!repo.currentlyUsedVersion && (!repo.Releases || repo.Releases.length === 0)) continue;
    const evaluation = evaluateReleaseStatus({
      repo: repo.fullName ? repo.fullName.toLowerCase() : null,
      currentlyUsedVersion: repo.currentlyUsedVersion,
      releases: repo.Releases || [],
      cooldownDays,
      now
    });
    summary.total++;
    summary[evaluation.upgrade_status] = (summary[evaluation.upgrade_status] || 0) + 1;
    evaluated.push({
      id: repo.id,
      repo: repo.fullName,
      currently_used_version: repo.currentlyUsedVersion || null,
      checked_at: toIso(repo.releasesLastFetched),
      fetch_error: repo.releasesFetchError || null,
      ...evaluation
    });
  }

  const filtered = updatesOnly
    ? evaluated.filter((item) => {
        if (item.upgrade_status === 'upgrade_available' || item.upgrade_status === 'latest_tag_risk') {
          return true;
        }
        return includeCooldown && item.upgrade_status === 'cooldown';
      })
    : evaluated;

  return {
    cooldown_days: cooldownDays,
    summary,
    total_matched: filtered.length,
    items: filtered.slice(0, limit)
  };
}

async function getBoundedStarReleases(repo, user, options = {}) {
  const limit = clampInt(options.limit, DEFAULT_RELEASE_LIMIT, 1, MAX_RELEASE_LIMIT);
  const maxBodyChars = clampInt(options.maxBodyChars, DEFAULT_RELEASE_BODY_CHARS, 200, MAX_RELEASE_BODY_CHARS);
  const cooldownDays = options.cooldownDays !== undefined
    ? options.cooldownDays
    : getDefaultCooldownDays();

  let releases;
  if (options.refresh === true || (!repo.releasesLastFetched && user?.accessToken)) {
    if (!user || !user.accessToken) {
      const err = new Error(TrackingService.MISSING_OAUTH_ERROR);
      err.status = 503;
      throw err;
    }
    releases = await ReleaseService.getRepositoryReleases(repo.id, user, options.refresh === true);
    await repo.reload();
  } else {
    releases = await Release.findAll({
      where: { repoId: repo.id },
      order: [['publishedAt', 'DESC NULLS LAST']],
      attributes: ['id', 'tagName', 'name', 'body', 'publishedAt', 'isPrerelease', 'isDraft']
    });
  }

  const evaluation = evaluateReleaseStatus({
    repo: repo.fullName ? repo.fullName.toLowerCase() : null,
    currentlyUsedVersion: repo.currentlyUsedVersion,
    releases,
    cooldownDays,
    now: options.now || new Date()
  });

  const slug = repo.fullName ? repo.fullName.toLowerCase() : null;
  const boundedReleases = releases.slice(0, limit).map((rel) => {
    const bodyResult = truncateBody(rel.body || '', maxBodyChars);
    return {
      tag_name: rel.tagName,
      name: rel.name || null,
      published_at: toIso(rel.publishedAt),
      is_prerelease: Boolean(rel.isPrerelease),
      url: slug ? `https://github.com/${slug}/releases/tag/${encodeURIComponent(rel.tagName)}` : null,
      body: bodyResult.text,
      body_truncated: bodyResult.truncated
    };
  });

  return {
    repo: {
      id: repo.id,
      full_name: repo.fullName,
      currently_used_version: repo.currentlyUsedVersion || null,
      latest_version: repo.latestVersion || null,
      update_available: Boolean(repo.updateAvailable),
      releases_last_fetched: toIso(repo.releasesLastFetched),
      releases_fetch_error: repo.releasesFetchError || null
    },
    evaluation,
    total_cached_releases: releases.length,
    releases: boundedReleases
  };
}

module.exports = {
  listStarReleaseEvaluations,
  getBoundedStarReleases
};
