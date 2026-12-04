/**
 * AI-native Stars Workbench query & safe-mutation service.
 *
 * Dedicated service layer so MCP tools perform server-side SQL search, bounded
 * pagination, compact projections, and non-destructive writes without expanding
 * the legacy `backend/src/routes/repos.js` file.
 *
 * Every repository read and write strictly enforces `UserId: userId`.
 */
const { Sequelize, Op } = require('sequelize');
const { Repo, Release } = require('../models');
const ReleaseService = require('./releaseService');
const { fetchRepoReadme } = require('./readmeProxyService');
const {
  listStarReleaseEvaluations,
  getBoundedStarReleases
} = require('./starReleaseQueryService');
const { normalizeTags, MAX_TAGS_PER_REPO } = require('../lib/tags');
const {
  normalizeRepoSlug,
  evaluateReleaseStatus,
  getDefaultCooldownDays
} = require('../lib/releasePolicy');

const MAX_NOTE_LENGTH = 20000;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 100;
const NOTES_EXCERPT_CHARS = 240;

const ALLOWED_SORTS = new Set([
  'starredAt',
  'stargazersCount',
  'name',
  'fullName',
  'forksCount',
  'pushedAt',
  'githubUpdatedAt'
]);

function createServiceError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function escapeLike(text) {
  return String(text).replace(/[\\%_]/g, '\\$&');
}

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

function toCompactStar(row) {
  const notes = typeof row.notes === 'string' && row.notes.trim() ? row.notes.trim() : null;
  return {
    id: row.id,
    full_name: row.fullName,
    url: row.url,
    description: row.description || null,
    language: row.language || null,
    stars: row.stargazersCount || 0,
    forks: row.forksCount || 0,
    custom_tags: row.customTags || [],
    topics: row.topics || [],
    has_notes: Boolean(notes),
    notes_excerpt: notes
      ? (notes.length > NOTES_EXCERPT_CHARS ? `${notes.slice(0, NOTES_EXCERPT_CHARS)}...` : notes)
      : null,
    starred_at: toIso(row.starredAt),
    pushed_at: toIso(row.pushedAt),
    is_followed: Boolean(row.isFollowed),
    archived: Boolean(row.archived),
    fork: Boolean(row.fork),
    latest_version: row.latestVersion || null,
    currently_used_version: row.currentlyUsedVersion || null,
    update_available: Boolean(row.updateAvailable)
  };
}

class StarWorkbenchService {
  static async findUserRepo(userId, { repoId, repoSlug } = {}) {
    if (repoId !== undefined && repoId !== null) {
      const id = Number.parseInt(repoId, 10);
      if (!Number.isInteger(id) || id <= 0) {
        throw createServiceError('repo_id must be a positive integer', 400);
      }
      const repo = await Repo.findOne({ where: { id, UserId: userId } });
      if (!repo) throw createServiceError(`Starred repository #${id} not found`, 404);
      return repo;
    }

    if (typeof repoSlug === 'string' && repoSlug.trim()) {
      const normalized = normalizeRepoSlug(repoSlug);
      if (!normalized) {
        throw createServiceError(`Invalid repo "${repoSlug}"; expected "owner/repo"`, 400);
      }
      const repo = await Repo.findOne({
        where: {
          UserId: userId,
          [Op.and]: [Sequelize.where(Sequelize.fn('lower', Sequelize.col('full_name')), normalized.repo)]
        }
      });
      if (!repo) {
        throw createServiceError(`Starred repository "${normalized.repo}" not found`, 404);
      }
      return repo;
    }

    throw createServiceError('Provide either "repo" ("owner/name") or "repo_id"', 400);
  }

  static async searchStars(userId, options = {}) {
    const limit = clampInt(options.limit, DEFAULT_SEARCH_LIMIT, 1, MAX_SEARCH_LIMIT);
    const offset = clampInt(options.offset, 0, 0, 100000);
    const sort = ALLOWED_SORTS.has(options.sort) ? options.sort : 'starredAt';
    const order = typeof options.order === 'string' && options.order.toLowerCase() === 'asc'
      ? 'ASC'
      : 'DESC';

    const where = { UserId: userId };
    const andConditions = [];

    if (options.onlyUnfollowed === true) {
      where.isFollowed = false;
    } else if (options.includeUnfollowed !== true) {
      where.isFollowed = true;
    }

    if (typeof options.updateAvailable === 'boolean') where.updateAvailable = options.updateAvailable;
    if (typeof options.archived === 'boolean') where.archived = options.archived;
    if (typeof options.fork === 'boolean') where.fork = options.fork;

    if (typeof options.language === 'string' && options.language.trim()) {
      where.language = { [Op.iLike]: escapeLike(options.language.trim()) };
    }

    if (options.hasNotes === true) {
      andConditions.push({ notes: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: '' }] } });
    } else if (options.hasNotes === false) {
      andConditions.push({ [Op.or]: [{ notes: null }, { notes: '' }] });
    }

    const rawTags = Array.isArray(options.tags)
      ? options.tags
      : typeof options.tags === 'string'
        ? options.tags.split(',')
        : [];
    const tagFilters = rawTags.map(t => String(t).trim()).filter(Boolean);
    if (tagFilters.length > 0) {
      andConditions.push({
        [Op.or]: [
          { customTags: { [Op.overlap]: tagFilters } },
          { topics: { [Op.overlap]: tagFilters } },
          { language: { [Op.in]: tagFilters } }
        ]
      });
    }

    if (typeof options.query === 'string' && options.query.trim()) {
      const pattern = `%${escapeLike(options.query.trim())}%`;
      andConditions.push({
        [Op.or]: [
          { fullName: { [Op.iLike]: pattern } },
          { description: { [Op.iLike]: pattern } },
          { notes: { [Op.iLike]: pattern } },
          { language: { [Op.iLike]: pattern } },
          Sequelize.where(Sequelize.fn('array_to_string', Sequelize.col('tags'), ' '), { [Op.iLike]: pattern }),
          Sequelize.where(Sequelize.fn('array_to_string', Sequelize.col('topics'), ' '), { [Op.iLike]: pattern })
        ]
      });
    }

    if (andConditions.length > 0) {
      where[Op.and] = andConditions;
    }

    const { count, rows } = await Repo.findAndCountAll({
      where,
      order: [[sort, `${order} NULLS LAST`], ['id', 'ASC']],
      limit,
      offset
    });

    return {
      total_matched: count,
      returned: rows.length,
      offset,
      limit,
      has_more: offset + rows.length < count,
      items: rows.map(toCompactStar)
    };
  }

  static async getStarDetail(userId, options = {}) {
    const repo = await this.findUserRepo(userId, options);
    const releases = await Release.findAll({
      where: { repoId: repo.id },
      order: [['publishedAt', 'DESC NULLS LAST']],
      attributes: ['id', 'tagName', 'name', 'publishedAt', 'isPrerelease', 'isDraft']
    });

    const cooldownDays = options.cooldownDays !== undefined
      ? options.cooldownDays
      : getDefaultCooldownDays();

    const evaluation = evaluateReleaseStatus({
      repo: repo.fullName ? repo.fullName.toLowerCase() : null,
      currentlyUsedVersion: repo.currentlyUsedVersion,
      releases,
      cooldownDays,
      now: options.now || new Date()
    });

    return {
      id: repo.id,
      full_name: repo.fullName,
      owner: repo.owner,
      name: repo.name,
      url: repo.url,
      description: repo.description || null,
      language: repo.language || null,
      default_branch: repo.defaultBranch || null,
      visibility: repo.visibility || null,
      stars: repo.stargazersCount || 0,
      forks: repo.forksCount || 0,
      watchers: repo.watchersCount || 0,
      custom_tags: repo.customTags || [],
      topics: repo.topics || [],
      notes: repo.notes || null,
      is_followed: Boolean(repo.isFollowed),
      archived: Boolean(repo.archived),
      fork: Boolean(repo.fork),
      is_template: Boolean(repo.isTemplate),
      starred_at: toIso(repo.starredAt),
      pushed_at: toIso(repo.pushedAt),
      github_created_at: toIso(repo.githubCreatedAt),
      github_updated_at: toIso(repo.githubUpdatedAt),
      has_releases: Boolean(repo.hasReleases),
      cached_release_count: releases.length,
      latest_version: repo.latestVersion || null,
      currently_used_version: repo.currentlyUsedVersion || null,
      effective_version: ReleaseService.getEffectiveVersion(repo),
      update_available: Boolean(repo.updateAvailable),
      releases_last_fetched: toIso(repo.releasesLastFetched),
      releases_fetch_error: repo.releasesFetchError || null,
      release_evaluation: evaluation
    };
  }

  static async getStarStats(userId) {
    const [[row], tagRows] = await Promise.all([
      Repo.findAll({
        where: { UserId: userId },
        attributes: [
          [Sequelize.fn('COUNT', Sequelize.col('id')), 'total'],
          [Sequelize.fn('COUNT', Sequelize.literal('CASE WHEN is_followed THEN 1 END')), 'followed'],
          [Sequelize.fn('COUNT', Sequelize.literal('CASE WHEN NOT is_followed THEN 1 END')), 'unfollowed'],
          [Sequelize.fn('COUNT', Sequelize.literal('CASE WHEN update_available AND is_followed THEN 1 END')), 'updatesAvailable'],
          [Sequelize.fn('COUNT', Sequelize.literal('CASE WHEN archived AND is_followed THEN 1 END')), 'archived'],
          [Sequelize.fn('COUNT', Sequelize.literal("CASE WHEN is_followed AND (tags IS NULL OR cardinality(tags) = 0) THEN 1 END")), 'untagged'],
          [Sequelize.fn('COUNT', Sequelize.literal("CASE WHEN is_followed AND notes IS NOT NULL AND btrim(notes) <> '' THEN 1 END")), 'withNotes'],
          [Sequelize.fn('SUM', Sequelize.literal('CASE WHEN is_followed THEN stargazers_count ELSE 0 END')), 'totalStars']
        ],
        raw: true
      }),
      Repo.findAll({
        where: { UserId: userId, isFollowed: true },
        attributes: ['customTags', 'language'],
        raw: true
      })
    ]);

    const customTagCounts = new Map();
    const languageCounts = new Map();
    for (const r of tagRows) {
      for (const tag of Array.isArray(r.customTags) ? r.customTags : []) {
        customTagCounts.set(tag, (customTagCounts.get(tag) || 0) + 1);
      }
      if (r.language) languageCounts.set(r.language, (languageCounts.get(r.language) || 0) + 1);
    }

    const sortCounts = (map, max) => Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, max);

    const toNumber = (value) => Number(value || 0);
    return {
      total: toNumber(row?.total),
      followed: toNumber(row?.followed),
      unfollowed: toNumber(row?.unfollowed),
      updates_available: toNumber(row?.updatesAvailable),
      archived: toNumber(row?.archived),
      untagged: toNumber(row?.untagged),
      with_notes: toNumber(row?.withNotes),
      total_stars: toNumber(row?.totalStars),
      unique_custom_tags: customTagCounts.size,
      top_custom_tags: sortCounts(customTagCounts, 15),
      top_languages: sortCounts(languageCounts, 15)
    };
  }

  static async listTags(userId, options = {}) {
    const limit = clampInt(options.limit, 100, 1, 500);
    const includeTopicsAndLanguages = options.includeTopicsAndLanguages === true;

    const repos = await Repo.findAll({
      where: { UserId: userId, isFollowed: true },
      attributes: ['customTags', 'topics', 'language'],
      raw: true
    });

    const customMap = new Map();
    const topicMap = new Map();
    const languageMap = new Map();
    const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1);

    for (const repo of repos) {
      for (const tag of Array.isArray(repo.customTags) ? repo.customTags : []) bump(customMap, tag);
      if (includeTopicsAndLanguages) {
        for (const topic of Array.isArray(repo.topics) ? repo.topics : []) bump(topicMap, topic);
        if (repo.language) bump(languageMap, repo.language);
      }
    }

    const toSorted = (map) => Array.from(map.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, limit);

    return {
      custom_tags: toSorted(customMap),
      ...(includeTopicsAndLanguages ? {
        topics: toSorted(topicMap),
        languages: toSorted(languageMap)
      } : {})
    };
  }

  static listStarReleaseEvaluations(userId, options = {}) {
    return listStarReleaseEvaluations(userId, options);
  }

  static async getStarReleases(userId, user, options = {}) {
    const repo = await this.findUserRepo(userId, options);
    return getBoundedStarReleases(repo, user, options);
  }

  static async getRepoReadme(user, options = {}) {
    if (options.repoId !== undefined && options.repoId !== null) {
      const repo = await this.findUserRepo(user.id, { repoId: options.repoId });
      return fetchRepoReadme(user, {
        owner: repo.owner,
        name: repo.name,
        maxChars: options.maxChars,
        refresh: options.refresh === true
      });
    }
    return fetchRepoReadme(user, {
      repoSlug: options.repoSlug,
      maxChars: options.maxChars,
      refresh: options.refresh === true
    });
  }

  static async updateStarTags(userId, options = {}) {
    const repo = await this.findUserRepo(userId, options);
    const action = options.action === 'remove' || options.action === 'delete' ? 'remove' : 'add';
    if (options.action !== undefined && !['add', 'remove', 'delete'].includes(options.action)) {
      throw createServiceError('action must be "add" or "remove"', 400);
    }

    const validated = normalizeTags(options.tags);
    if (validated.error) throw createServiceError(validated.error, 400);

    const existing = Array.isArray(repo.customTags) ? repo.customTags : [];
    let updatedTags;
    if (action === 'remove') {
      updatedTags = existing.filter(tag => !validated.tags.includes(tag));
    } else {
      updatedTags = [...new Set([...existing, ...validated.tags])];
      if (updatedTags.length > MAX_TAGS_PER_REPO) {
        throw createServiceError(`A repository can hold at most ${MAX_TAGS_PER_REPO} tags`, 400);
      }
    }

    await repo.update({ customTags: updatedTags });
    return { id: repo.id, full_name: repo.fullName, action, tags: updatedTags };
  }

  static async updateStarNotes(userId, options = {}) {
    const repo = await this.findUserRepo(userId, options);
    const { notes } = options;
    if (notes !== null && typeof notes !== 'string') {
      throw createServiceError('notes must be a string or null', 400);
    }
    if (typeof notes === 'string' && notes.length > MAX_NOTE_LENGTH) {
      throw createServiceError(`Notes are limited to ${MAX_NOTE_LENGTH} characters`, 400);
    }

    const value = typeof notes === 'string' && notes.trim() === '' ? null : notes;
    await repo.update({ notes: value });
    return { id: repo.id, full_name: repo.fullName, notes: value };
  }

  static async updateStarVersion(userId, options = {}) {
    const repo = await this.findUserRepo(userId, options);
    const version = options.version === null || options.version === undefined || String(options.version).trim() === ''
      ? null
      : String(options.version).trim();

    const updated = await ReleaseService.updateCurrentlyUsedVersion(repo.id, userId, version);
    return {
      id: updated.id,
      full_name: updated.fullName,
      latest_version: updated.latestVersion || null,
      currently_used_version: updated.currentlyUsedVersion || null,
      effective_version: ReleaseService.getEffectiveVersion(updated),
      update_available: Boolean(updated.updateAvailable)
    };
  }
}

module.exports = StarWorkbenchService;
