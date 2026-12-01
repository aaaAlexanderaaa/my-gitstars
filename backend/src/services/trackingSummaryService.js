/**
 * Read-only query and v1 JSON envelope builder for programmatic release tracking.
 *
 * Separated from write/refresh orchestration in `trackingService.js` so GET
 * endpoints remain strictly side-effect-free (except explicit `?refresh=true`
 * on single-repo release inspection) and each file stays focused and cohesive.
 */
const { Op } = require('sequelize');
const { TrackedRepo, TrackedRelease } = require('../models');
const TrackingService = require('./trackingService');
const {
  getDefaultCooldownDays,
  evaluateReleaseStatus
} = require('../lib/releasePolicy');

const STALE_AFTER_SECONDS = 28800; // 8 hours (6h tick + 2h buffer)

function createNotFoundError(message) {
  const err = new Error(message);
  err.status = 404;
  return err;
}

class TrackingSummaryService {
  /**
   * Build the shared v1 read-only release summary envelope (ADR-001).
   * Strictly side-effect-free on GET.
   */
  static async buildReleaseSummary(options = {}) {
    const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    const nowMs = now.getTime();
    const cooldownDays = options.cooldownDays !== undefined
      ? options.cooldownDays
      : getDefaultCooldownDays();
    const updatesOnly = options.updatesOnly === true;
    const includeCooldown = options.includeCooldown === true;

    const where = {};
    if (Array.isArray(options.repos) && options.repos.length > 0) {
      where.repo = { [Op.in]: options.repos };
    }

    const [trackedRepos, tokenUser] = await Promise.all([
      TrackedRepo.findAll({
        where,
        include: [{
          model: TrackedRelease,
          as: 'releases',
          required: false
        }],
        order: [['repo', 'ASC']]
      }),
      TrackingService.resolveTrackingUser()
    ]);

    const evaluatedAll = trackedRepos.map((row) => {
      const evaluation = evaluateReleaseStatus({
        repo: row.repo,
        currentlyUsedVersion: row.currentlyUsedVersion,
        releases: row.releases || [],
        cooldownDays,
        now
      });

      const primaryRelease = evaluation.safe || evaluation.latest;
      return {
        repo: row.repo,
        currently_used_version: row.currentlyUsedVersion || null,
        upgrade_status: evaluation.upgrade_status,
        update_available: evaluation.update_available,
        cooldown_days: evaluation.cooldown_days,
        latest_version: evaluation.latest_version,
        safe_version: evaluation.safe_version,
        latest: evaluation.latest,
        safe: evaluation.safe,
        release_url: primaryRelease ? primaryRelease.url : null,
        published_at: primaryRelease ? primaryRelease.published_at : null,
        checked_at: row.releasesLastFetched ? row.releasesLastFetched.toISOString() : null,
        fetch_error: row.releasesFetchError || null
      };
    });

    const summary = {
      total: evaluatedAll.length,
      upgrade_available: 0,
      cooldown: 0,
      up_to_date: 0,
      latest_tag_risk: 0,
      unknown: 0,
      fetch_errors: 0
    };

    let newestSuccessCheckMs = null;
    let unfetchedCount = 0;
    let failedWithoutCacheCount = 0;

    for (let i = 0; i < evaluatedAll.length; i++) {
      const item = evaluatedAll[i];
      const rawRow = trackedRepos[i];
      summary[item.upgrade_status] = (summary[item.upgrade_status] || 0) + 1;
      if (item.fetch_error) summary.fetch_errors++;
      if (!rawRow.releasesLastFetched) unfetchedCount++;
      if (item.fetch_error && !item.latest) failedWithoutCacheCount++;
      if (rawRow.releasesLastFetched && !item.fetch_error) {
        const ts = rawRow.releasesLastFetched.getTime();
        if (newestSuccessCheckMs === null || ts > newestSuccessCheckMs) {
          newestSuccessCheckMs = ts;
        }
      }
    }

    let status = 'ok';
    let topError = null;
    const staleThresholdMs = STALE_AFTER_SECONDS * 1000;

    if (!tokenUser && trackedRepos.length > 0 && newestSuccessCheckMs === null) {
      status = 'failed';
      topError = TrackingService.MISSING_OAUTH_ERROR;
    } else if (trackedRepos.length > 0 && failedWithoutCacheCount === trackedRepos.length) {
      status = 'failed';
      topError = evaluatedAll.find(i => i.fetch_error)?.fetch_error || 'All tracked repositories failed to refresh';
    } else if (
      trackedRepos.length > 0 &&
      newestSuccessCheckMs !== null &&
      (nowMs - newestSuccessCheckMs) > staleThresholdMs
    ) {
      status = 'stale';
    } else if (summary.fetch_errors > 0 || unfetchedCount > 0) {
      status = 'partial';
      if (!tokenUser && unfetchedCount > 0) {
        topError = TrackingService.MISSING_OAUTH_ERROR;
      }
    }

    const filteredItems = updatesOnly
      ? evaluatedAll.filter((item) => {
          if (item.upgrade_status === 'upgrade_available' || item.upgrade_status === 'latest_tag_risk') {
            return true;
          }
          return includeCooldown && item.upgrade_status === 'cooldown';
        })
      : evaluatedAll;

    return {
      schema_version: 1,
      domain: 'opensource_releases',
      owner: 'my-gitstars',
      host_id: 'fleet',
      generated_at: now.toISOString(),
      stale_after_seconds: STALE_AFTER_SECONDS,
      status,
      error: topError,
      summary,
      delta: { added: [], changed: [], removed: [] },
      items: filteredItems
    };
  }

  /**
   * Full card payload for the human Release Tracking UI view.
   */
  static async listTrackedRepos(options = {}) {
    const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    const cooldownDays = options.cooldownDays !== undefined
      ? options.cooldownDays
      : getDefaultCooldownDays();

    const rows = await TrackedRepo.findAll({
      include: [{
        model: TrackedRelease,
        as: 'releases',
        required: false
      }],
      order: [['updatedAt', 'DESC'], ['repo', 'ASC']]
    });

    return {
      cooldown_days: cooldownDays,
      repos: rows.map((row) => {
        const evaluation = evaluateReleaseStatus({
          repo: row.repo,
          currentlyUsedVersion: row.currentlyUsedVersion,
          releases: row.releases || [],
          cooldownDays,
          now
        });
        return {
          id: row.id,
          repo: row.repo,
          owner: row.owner,
          name: row.name,
          url: `https://github.com/${row.repo}`,
          source: row.source,
          notes: row.notes,
          customTags: row.customTags || [],
          description: row.description,
          language: row.language,
          stargazersCount: row.stargazersCount,
          forksCount: row.forksCount,
          topics: row.topics || [],
          currentlyUsedVersion: row.currentlyUsedVersion,
          hasReleases: row.hasReleases,
          releasesLastFetched: row.releasesLastFetched,
          releasesFetchError: row.releasesFetchError,
          updatedAt: row.updatedAt,
          ...evaluation
        };
      })
    };
  }

  static async getTrackedRepoReleases(trackedRepoId, options = {}) {
    const tracked = await TrackedRepo.findByPk(trackedRepoId);
    if (!tracked) {
      throw createNotFoundError('Tracked repository not found');
    }

    const shouldRefresh = options.refresh === true || !tracked.releasesLastFetched;
    if (shouldRefresh) {
      try {
        await TrackingService.refreshTrackedRepo(tracked.id, options.githubService || null, {
          user: options.user || null
        });
        await tracked.reload();
      } catch (error) {
        await tracked.reload();
        if (options.refresh === true) {
          if (error.status === 503) throw error;
          // Map upstream GitHub errors (e.g., 404 repo missing, 401 bad token) to 502
          // so callers never confuse them with a missing local TrackedRepo ID or expired session.
          const upstreamErr = new Error(tracked.releasesFetchError || error.message || 'Upstream GitHub refresh failed');
          upstreamErr.status = 502;
          throw upstreamErr;
        }
      }
    }

    const releases = await TrackedRelease.findAll({
      where: { trackedRepoId: tracked.id },
      order: [['publishedAt', 'DESC NULLS LAST']]
    });

    const cooldownDays = options.cooldownDays !== undefined
      ? options.cooldownDays
      : getDefaultCooldownDays();
    const evaluation = evaluateReleaseStatus({
      repo: tracked.repo,
      currentlyUsedVersion: tracked.currentlyUsedVersion,
      releases,
      cooldownDays,
      now: options.now || new Date()
    });

    return {
      tracked: {
        id: tracked.id,
        repo: tracked.repo,
        currentlyUsedVersion: tracked.currentlyUsedVersion,
        source: tracked.source,
        notes: tracked.notes,
        customTags: tracked.customTags || [],
        releasesLastFetched: tracked.releasesLastFetched,
        releasesFetchError: tracked.releasesFetchError,
        ...evaluation
      },
      releases: releases.map(r => ({
        id: r.id,
        tagName: r.tagName,
        name: r.name,
        body: r.body,
        htmlUrl: r.htmlUrl,
        publishedAt: r.publishedAt,
        isPrerelease: r.isPrerelease,
        isDraft: r.isDraft
      }))
    };
  }
}

module.exports = TrackingSummaryService;
