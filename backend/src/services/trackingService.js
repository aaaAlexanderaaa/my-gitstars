/**
 * Programmatic open-source release tracking write & refresh service
 * (`TrackedRepos` / `TrackedReleases`).
 *
 * Operates independently of GitHub stars (`Repos`) so downstream inventory scripts
 * and the Release Tracking UI can register normalized lowercase `owner/repo` entries
 * and refresh upstream releases using the stored OAuth `User.accessToken` (ADR-001).
 */
const { Op } = require('sequelize');
const { sequelize, User, TrackedRepo, TrackedRelease } = require('../models');
const GitHubService = require('./githubService');
const { normalizeTags, MAX_TAGS_PER_REPO } = require('../lib/tags');
const { DAY_MS, normalizeRepoSlug } = require('../lib/releasePolicy');

const MAX_SYNC_BATCH = 500;
const MAX_REFRESH_PER_RUN = 50;
const REFRESH_PACE_MS = 1000;
const ERROR_RETRY_AFTER_MS = 30 * 60 * 1000;
const MAX_NOTE_LENGTH = 20000;
const MAX_SOURCE_LENGTH = 120;
const MAX_VERSION_LENGTH = 120;
const MISSING_OAUTH_ERROR = 'Sign in once via GitHub OAuth to enable release refreshes';

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function createInputError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function cleanOptionalText(value, maxLength, fieldName) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw createInputError(`${fieldName} must be a string or null`);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw createInputError(`${fieldName} must be at most ${maxLength} characters`);
  }
  return trimmed;
}

function cleanOptionalTags(value) {
  if (value === undefined) return undefined;
  if (value === null) return [];
  if (Array.isArray(value) && value.length === 0) return [];
  if (typeof value === 'string' && value.trim() === '') return [];
  const parsed = normalizeTags(value);
  if (parsed.error) throw createInputError(parsed.error);
  if (parsed.tags.length > MAX_TAGS_PER_REPO) {
    throw createInputError(`At most ${MAX_TAGS_PER_REPO} tags are allowed per repository`);
  }
  return parsed.tags;
}

function parseSyncEntry(raw, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw createInputError(`Item ${index} must be an object`);
  }
  const normalized = normalizeRepoSlug(raw.repo);
  if (!normalized) {
    throw createInputError(`Item ${index} has an invalid repo slug; expected "owner/repo"`);
  }

  const rawVersion = raw.currently_used_version !== undefined
    ? raw.currently_used_version
    : raw.currentlyUsedVersion;

  return {
    ...normalized,
    currentlyUsedVersion: cleanOptionalText(rawVersion, MAX_VERSION_LENGTH, 'currently_used_version'),
    source: cleanOptionalText(raw.source, MAX_SOURCE_LENGTH, 'source'),
    notes: cleanOptionalText(raw.notes, MAX_NOTE_LENGTH, 'notes'),
    customTags: cleanOptionalTags(raw.tags !== undefined ? raw.tags : raw.customTags)
  };
}

class TrackingService {
  /**
   * Resolve the stored GitHub OAuth token per ADR-001 Option B2.
   * Honors optional `TRACKING_GITHUB_USER` in multi-user deployments.
   */
  static async resolveTrackingUser() {
    const preferredUsername = String(process.env.TRACKING_GITHUB_USER || '').trim();
    const where = {
      accessToken: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: '' }] }
    };
    if (preferredUsername) {
      where.username = preferredUsername;
    }

    return User.findOne({
      where,
      attributes: ['id', 'username', 'accessToken'],
      order: [['updatedAt', 'DESC']]
    });
  }

  /**
   * Idempotently register or update tracked `owner/repo` entries.
   * Never requires or mutates GitHub stars (`Repos`).
   */
  static async syncTrackedRepos(rawItems, options = {}) {
    if (!Array.isArray(rawItems)) {
      throw createInputError('Request payload must be an array of repositories or { repos: [...] }');
    }
    if (rawItems.length > MAX_SYNC_BATCH) {
      throw createInputError(`At most ${MAX_SYNC_BATCH} tracked repositories can be synced at once`);
    }

    const mode = options.mode === 'replace' ? 'replace' : 'upsert';
    if (options.mode !== undefined && options.mode !== 'upsert' && options.mode !== 'replace') {
      throw createInputError('mode must be "upsert" or "replace"');
    }

    // Deduplicate within the same payload (last occurrence wins).
    const dedupedMap = new Map();
    rawItems.forEach((entry, idx) => {
      const parsed = parseSyncEntry(entry, idx);
      dedupedMap.set(parsed.repo, parsed);
    });
    const entries = Array.from(dedupedMap.values());

    if (mode === 'replace' && entries.length === 0 && options.allowEmptyReplace !== true) {
      throw createInputError(
        'Refusing empty replace sync without allow_empty_replace=true to prevent accidental deletion'
      );
    }

    let created = 0;
    let updated = 0;
    let removed = 0;

    const savedRows = await sequelize.transaction(async (transaction) => {
      const existingRows = entries.length > 0
        ? await TrackedRepo.findAll({
            where: { repo: { [Op.in]: entries.map(e => e.repo) } },
            transaction
          })
        : [];
      const existingBySlug = new Map(existingRows.map(r => [r.repo, r]));

      const rows = [];
      for (const entry of entries) {
        const existing = existingBySlug.get(entry.repo);
        if (!existing) {
          const createdRow = await TrackedRepo.create({
            repo: entry.repo,
            owner: entry.owner,
            name: entry.name,
            currentlyUsedVersion: entry.currentlyUsedVersion ?? null,
            source: entry.source ?? null,
            notes: entry.notes ?? null,
            customTags: entry.customTags ?? []
          }, { transaction });
          created++;
          rows.push(createdRow);
        } else {
          const patch = {};
          if (entry.currentlyUsedVersion !== undefined) {
            patch.currentlyUsedVersion = entry.currentlyUsedVersion;
          }
          if (entry.source !== undefined) patch.source = entry.source;
          if (entry.notes !== undefined) patch.notes = entry.notes;
          if (entry.customTags !== undefined) patch.customTags = entry.customTags;

          if (Object.keys(patch).length > 0) {
            await existing.update(patch, { transaction });
          }
          updated++;
          rows.push(existing);
        }
      }

      if (mode === 'replace') {
        const keepSlugs = entries.map(e => e.repo);
        const whereDelete = keepSlugs.length > 0
          ? { repo: { [Op.notIn]: keepSlugs } }
          : {};
        removed = await TrackedRepo.destroy({ where: whereDelete, transaction });
      }

      return rows;
    });

    return {
      synced: savedRows.length,
      created,
      updated,
      removed,
      mode,
      items: savedRows.map(r => ({
        id: r.id,
        repo: r.repo,
        currently_used_version: r.currentlyUsedVersion,
        source: r.source,
        notes: r.notes,
        tags: r.customTags || []
      }))
    };
  }

  static async pruneDeletedTrackedReleases(trackedRepoId, fetchedReleases) {
    const publishedTimes = fetchedReleases
      .map(release => (release.publishedAt ? release.publishedAt.getTime() : null))
      .filter(time => time !== null);

    if (publishedTimes.length === 0) return 0;

    const oldestFetched = new Date(Math.min(...publishedTimes));
    const keepIds = fetchedReleases.map(release => release.githubReleaseId);

    return TrackedRelease.destroy({
      where: {
        trackedRepoId,
        publishedAt: { [Op.gte]: oldestFetched },
        githubReleaseId: { [Op.notIn]: keepIds }
      }
    });
  }

  /**
   * Fetch upstream repository metadata and releases for one tracked repository.
   * Distinguishes a missing/inaccessible repo (404 -> recorded in `releasesFetchError`)
   * from a valid repository that simply has zero releases.
   */
  static async refreshTrackedRepo(trackedRepoId, githubServiceOverride = null, options = {}) {
    const tracked = await TrackedRepo.findByPk(trackedRepoId);
    if (!tracked) {
      throw createInputError('Tracked repository not found', 404);
    }

    let ghService = githubServiceOverride;
    if (!ghService) {
      const tokenUser = options.user || await this.resolveTrackingUser();
      if (!tokenUser || !tokenUser.accessToken) {
        await tracked.update({ releasesFetchError: MISSING_OAUTH_ERROR });
        throw createInputError(MISSING_OAUTH_ERROR, 503);
      }
      ghService = new GitHubService(tokenUser.accessToken);
    }

    try {
      let metadata = null;
      if (typeof ghService.getRepositoryMetadata === 'function') {
        metadata = await ghService.getRepositoryMetadata(tracked.owner, tracked.name);
      }

      const fetched = (await ghService.getRepositoryReleases(tracked.owner, tracked.name))
        .filter(release => !release.isDraft);

      const releases = [...fetched].sort(
        (a, b) => (b.publishedAt ? b.publishedAt.getTime() : 0) - (a.publishedAt ? a.publishedAt.getTime() : 0)
      );

      const stored = [];
      for (const releaseData of releases) {
        const [row, wasCreated] = await TrackedRelease.findOrCreate({
          where: {
            trackedRepoId: tracked.id,
            githubReleaseId: releaseData.githubReleaseId
          },
          defaults: {
            trackedRepoId: tracked.id,
            githubReleaseId: releaseData.githubReleaseId,
            tagName: releaseData.tagName,
            name: releaseData.name || null,
            body: releaseData.body || null,
            htmlUrl: releaseData.htmlUrl || null,
            publishedAt: releaseData.publishedAt || null,
            isPrerelease: Boolean(releaseData.isPrerelease),
            isDraft: Boolean(releaseData.isDraft)
          }
        });
        if (!wasCreated) {
          await row.update({
            tagName: releaseData.tagName,
            name: releaseData.name || null,
            body: releaseData.body || null,
            htmlUrl: releaseData.htmlUrl || null,
            publishedAt: releaseData.publishedAt || null,
            isPrerelease: Boolean(releaseData.isPrerelease),
            isDraft: Boolean(releaseData.isDraft)
          });
        }
        stored.push(row);
      }

      if (releases.length > 0) {
        await this.pruneDeletedTrackedReleases(tracked.id, releases);
      } else {
        await TrackedRelease.destroy({ where: { trackedRepoId: tracked.id } });
      }

      await tracked.update({
        ...(metadata ? {
          description: metadata.description,
          language: metadata.language,
          stargazersCount: metadata.stargazersCount,
          forksCount: metadata.forksCount,
          topics: metadata.topics
        } : {}),
        hasReleases: releases.length > 0,
        releasesLastFetched: new Date(),
        releasesFetchError: null
      });

      return stored;
    } catch (error) {
      const status = error.status || error.response?.status;
      const message = status === 404
        ? `Repository ${tracked.repo} not found or inaccessible on GitHub (404)`
        : String(error.message || error).slice(0, 500);

      const windowMs = Number.isFinite(options.minFetchAgeMs) && options.minFetchAgeMs > ERROR_RETRY_AFTER_MS
        ? options.minFetchAgeMs
        : DAY_MS;

      await tracked.update({
        releasesLastFetched: new Date(Date.now() - Math.max(0, windowMs - ERROR_RETRY_AFTER_MS)),
        releasesFetchError: message
      });
      throw error;
    }
  }

  /**
   * Batch refresh tracked repositories oldest-fetched first with rate-limit guards.
   */
  static async refreshTrackedRepos(options = {}) {
    const limit = Math.min(
      Number.isInteger(options.limit) && options.limit > 0 ? options.limit : MAX_REFRESH_PER_RUN,
      MAX_REFRESH_PER_RUN
    );
    const force = options.force === true;
    const minFetchAgeMs = Number.isFinite(options.minFetchAgeMs) && options.minFetchAgeMs >= 0
      ? options.minFetchAgeMs
      : 6 * 60 * 60 * 1000;
    const paceMs = Number.isFinite(options.paceMs) && options.paceMs >= 0 ? options.paceMs : REFRESH_PACE_MS;

    const where = {};
    if (Array.isArray(options.ids)) {
      where.id = { [Op.in]: options.ids };
    }
    if (!force) {
      const cutoff = new Date(Date.now() - minFetchAgeMs);
      where[Op.or] = [
        { releasesLastFetched: null },
        { releasesLastFetched: { [Op.lte]: cutoff } }
      ];
    }

    const candidates = await TrackedRepo.findAll({
      where,
      limit,
      order: [['releasesLastFetched', 'ASC NULLS FIRST'], ['id', 'ASC']]
    });

    if (candidates.length === 0) {
      return { processed: 0, successful: 0, failed: 0, skippedRateLimit: 0, errors: [] };
    }

    let ghService = options.githubService || null;
    if (!ghService) {
      const tokenUser = options.user || await this.resolveTrackingUser();
      if (!tokenUser || !tokenUser.accessToken) {
        return {
          processed: 0,
          successful: 0,
          failed: candidates.length,
          skippedRateLimit: 0,
          errors: [{ error: MISSING_OAUTH_ERROR }]
        };
      }
      ghService = new GitHubService(tokenUser.accessToken);
    }

    const results = {
      processed: 0,
      successful: 0,
      failed: 0,
      skippedRateLimit: 0,
      errors: []
    };

    for (const tracked of candidates) {
      if (ghService.rateLimitRemaining !== null && ghService.rateLimitRemaining < 50) {
        results.skippedRateLimit = candidates.length - results.processed;
        break;
      }

      let stopForRateLimit = false;
      try {
        await this.refreshTrackedRepo(tracked.id, ghService, { minFetchAgeMs });
        results.successful++;
      } catch (error) {
        results.failed++;
        results.errors.push({ repo: tracked.repo, error: error.message });
        const isRateLimitError =
          error.status === 403 && (
            error.message?.toLowerCase().includes('rate limit') ||
            error.response?.headers?.['x-ratelimit-remaining'] === '0'
          );
        if (isRateLimitError || error.status === 401) {
          stopForRateLimit = true;
        }
      } finally {
        results.processed++;
      }

      if (stopForRateLimit) {
        results.skippedRateLimit = candidates.length - results.processed;
        break;
      }
      if (paceMs > 0 && results.processed < candidates.length) {
        await delay(paceMs);
      }
    }

    return results;
  }

  static async updateTrackedRepo(trackedRepoId, patch = {}) {
    const tracked = await TrackedRepo.findByPk(trackedRepoId);
    if (!tracked) {
      throw createInputError('Tracked repository not found', 404);
    }

    const updates = {};
    const rawVersion = patch.currently_used_version !== undefined
      ? patch.currently_used_version
      : patch.currentlyUsedVersion;
    if (rawVersion !== undefined) {
      updates.currentlyUsedVersion = cleanOptionalText(rawVersion, MAX_VERSION_LENGTH, 'currently_used_version');
    }
    if (patch.source !== undefined) {
      updates.source = cleanOptionalText(patch.source, MAX_SOURCE_LENGTH, 'source');
    }
    if (patch.notes !== undefined) {
      updates.notes = cleanOptionalText(patch.notes, MAX_NOTE_LENGTH, 'notes');
    }
    const rawTags = patch.tags !== undefined ? patch.tags : patch.customTags;
    if (rawTags !== undefined) {
      updates.customTags = cleanOptionalTags(rawTags);
    }

    await tracked.update(updates);
    await tracked.reload();
    return tracked;
  }

  static async deleteTrackedRepo(trackedRepoId) {
    const deleted = await TrackedRepo.destroy({ where: { id: trackedRepoId } });
    if (deleted === 0) {
      throw createInputError('Tracked repository not found', 404);
    }
    return { deleted: true, id: trackedRepoId };
  }
}

TrackingService.MISSING_OAUTH_ERROR = MISSING_OAUTH_ERROR;

module.exports = TrackingService;
