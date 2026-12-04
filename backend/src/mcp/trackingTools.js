/**
 * MCP tools for Programmatic Open-Source Release Tracking (`TrackedRepos` / `TrackedReleases`).
 *
 * Registered for both `tracking` (`API_BEARER_TOKEN`) and `full` (`MCP_BEARER_TOKEN` / session)
 * scopes. Write tools are omitted when `readOnly` is true, and destructive deletes/replace wipes
 * are never exposed through MCP.
 */
const { z } = require('zod');
const TrackingService = require('../services/trackingService');
const TrackingSummaryService = require('../services/trackingSummaryService');
const { TrackedRepo } = require('../models');
const { Op } = require('sequelize');
const { normalizeRepoSlug, parseCooldownDaysParam } = require('../lib/releasePolicy');
const {
  toolJsonResult,
  toolErrorResult,
  truncateText,
  resolveTrackedRepoByRef
} = require('./formatters');

const UPGRADE_STATUSES = [
  'upgrade_available',
  'cooldown',
  'up_to_date',
  'latest_tag_risk',
  'unknown'
];

function registerTrackingTools(server, context) {
  const { readOnly = false, user = null } = context;

  server.registerTool(
    'get_release_summary',
    {
      title: 'Get Tracked Release Summary',
      description: 'Return the read-only v1 JSON release summary envelope across programmatically tracked repositories, evaluated against the supply-chain cooldown window (default 7 days; pass cooldown_days=0 for emergency CVE checks).',
      inputSchema: {
        updates_only: z.boolean().optional().describe('When true, return only upgrade_available and latest_tag_risk items (plus cooldown if include_cooldown is true).'),
        include_cooldown: z.boolean().optional().describe('Include cooldown items when updates_only is true.'),
        cooldown_days: z.number().int().min(0).max(3650).optional().describe('Override RELEASE_COOLDOWN_DAYS (0 disables cooldown for urgent security checks).'),
        repos: z.array(z.string()).max(100).optional().describe('Optional list of owner/repo slugs to filter results.')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async (args) => {
      try {
        const cooldown = parseCooldownDaysParam(args.cooldown_days);
        if (!cooldown.valid) throw new Error(cooldown.error);

        let normalizedRepos = null;
        if (Array.isArray(args.repos) && args.repos.length > 0) {
          normalizedRepos = args.repos.map((slug) => {
            const parsed = normalizeRepoSlug(slug);
            if (!parsed) throw new Error(`Invalid repo "${slug}"; expected "owner/repo"`);
            return parsed.repo;
          });
        }

        const envelope = await TrackingSummaryService.buildReleaseSummary({
          updatesOnly: args.updates_only === true,
          includeCooldown: args.include_cooldown === true,
          cooldownDays: cooldown.value,
          repos: normalizedRepos
        });
        return toolJsonResult(envelope);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'list_tracked_repos',
    {
      title: 'List Tracked Repositories',
      description: 'List programmatically tracked repositories with GitHub metadata, custom tags, notes, and cooldown evaluation. Supports filtering by upgrade_status, source, or keyword plus pagination.',
      inputSchema: {
        query: z.string().optional().describe('Case-insensitive substring search across repo, source, notes, description, tags, and language.'),
        upgrade_status: z.enum(UPGRADE_STATUSES).optional().describe('Filter by computed upgrade_status.'),
        source: z.string().optional().describe('Filter by source label (case-insensitive substring).'),
        cooldown_days: z.number().int().min(0).max(3650).optional().describe('Override default cooldown window in days.'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum items to return (default 25, max 100).'),
        offset: z.number().int().min(0).optional().describe('Pagination offset (default 0).')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async (args) => {
      try {
        const cooldown = parseCooldownDaysParam(args.cooldown_days);
        if (!cooldown.valid) throw new Error(cooldown.error);

        const data = await TrackingSummaryService.listTrackedRepos({ cooldownDays: cooldown.value });
        const needle = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const sourceNeedle = typeof args.source === 'string' ? args.source.trim().toLowerCase() : '';

        let filtered = data.repos;
        if (args.upgrade_status) {
          filtered = filtered.filter(item => item.upgrade_status === args.upgrade_status);
        }
        if (sourceNeedle) {
          filtered = filtered.filter(item => (item.source || '').toLowerCase().includes(sourceNeedle));
        }
        if (needle) {
          filtered = filtered.filter((item) => {
            const haystack = [
              item.repo,
              item.source,
              item.notes,
              item.description,
              item.language,
              ...(item.customTags || []),
              ...(item.topics || [])
            ].filter(Boolean).join(' ').toLowerCase();
            return haystack.includes(needle);
          });
        }

        const limit = args.limit ?? 25;
        const offset = args.offset ?? 0;
        const page = filtered.slice(offset, offset + limit);

        return toolJsonResult({
          cooldown_days: data.cooldown_days,
          total_tracked: data.repos.length,
          total_matched: filtered.length,
          returned: page.length,
          offset,
          limit,
          has_more: offset + page.length < filtered.length,
          items: page
        });
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'get_tracked_repo_releases',
    {
      title: 'Get Tracked Repository Releases',
      description: 'Read cooldown evaluation and bounded release changelogs for a tracked repository (identified by owner/repo slug or numeric ID). Set refresh=true to pull fresh data from GitHub.',
      inputSchema: {
        repo: z.string().optional().describe('Normalized "owner/repo" slug (preferred).'),
        id: z.number().int().positive().optional().describe('Internal numeric TrackedRepo ID (alternative to repo).'),
        refresh: z.boolean().optional().describe('Force a live refresh from GitHub (default false; uses cached releases when present).'),
        cooldown_days: z.number().int().min(0).max(3650).optional().describe('Override default cooldown window in days.'),
        limit: z.number().int().min(1).max(30).optional().describe('Maximum releases to return (default 5, max 30).'),
        max_body_chars: z.number().int().min(200).max(12000).optional().describe('Truncate each release changelog body to this many characters (default 2000).')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (args) => {
      try {
        const cooldown = parseCooldownDaysParam(args.cooldown_days);
        if (!cooldown.valid) throw new Error(cooldown.error);

        const row = await resolveTrackedRepoByRef({ id: args.id, repo: args.repo });
        const data = await TrackingSummaryService.getTrackedRepoReleases(row.id, {
          refresh: args.refresh === true,
          cooldownDays: cooldown.value,
          user
        });

        const limit = args.limit ?? 5;
        const maxBodyChars = args.max_body_chars ?? 2000;
        const bounded = data.releases.slice(0, limit).map((rel) => {
          const sliced = truncateText(rel.body || '', maxBodyChars);
          return {
            tag_name: rel.tagName,
            name: rel.name || null,
            published_at: rel.publishedAt ? new Date(rel.publishedAt).toISOString() : null,
            is_prerelease: Boolean(rel.isPrerelease),
            url: rel.htmlUrl || null,
            body: sliced.text,
            body_truncated: sliced.truncated
          };
        });

        return toolJsonResult({
          tracked: data.tracked,
          total_cached_releases: data.releases.length,
          releases: bounded
        });
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  if (readOnly) return;

  server.registerTool(
    'upsert_tracked_repos',
    {
      title: 'Upsert Tracked Repositories',
      description: 'Idempotently register or update programmatically tracked owner/repo entries and running versions (upsert mode only; preserves omitted fields and never deletes other entries or modifies GitHub stars).',
      inputSchema: {
        repos: z.array(z.object({
          repo: z.string().describe('GitHub repository slug in "owner/repo" format.'),
          currently_used_version: z.string().nullable().optional().describe('Running version tag (e.g. "3.2.1", "v1.4.0", or null to clear).'),
          source: z.string().nullable().optional().describe('Optional inventory origin label (e.g. "compose-edge").'),
          notes: z.string().nullable().optional().describe('Optional notes (max 20,000 chars).'),
          tags: z.array(z.string()).optional().describe('Optional custom tags (letters, digits, _, ., -).')
        })).min(1).max(100).describe('List of repositories to register or update.')
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async (args) => {
      try {
        const result = await TrackingService.syncTrackedRepos(args.repos, { mode: 'upsert' });
        return toolJsonResult(result);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'update_tracked_repo',
    {
      title: 'Update Tracked Repository',
      description: 'Update currently_used_version, source, notes, or tags for one programmatically tracked repository (by owner/repo slug or ID).',
      inputSchema: {
        repo: z.string().optional().describe('Normalized "owner/repo" slug.'),
        id: z.number().int().positive().optional().describe('Internal numeric TrackedRepo ID.'),
        currently_used_version: z.string().nullable().optional().describe('New running version string, or null to clear.'),
        source: z.string().nullable().optional().describe('New source label, or null to clear.'),
        notes: z.string().nullable().optional().describe('New notes text, or null to clear.'),
        tags: z.array(z.string()).optional().describe('Replacement list of custom tags.')
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async (args) => {
      try {
        const row = await resolveTrackedRepoByRef({ id: args.id, repo: args.repo });
        const patch = {};
        if (args.currently_used_version !== undefined) patch.currently_used_version = args.currently_used_version;
        if (args.source !== undefined) patch.source = args.source;
        if (args.notes !== undefined) patch.notes = args.notes;
        if (args.tags !== undefined) patch.tags = args.tags;

        await TrackingService.updateTrackedRepo(row.id, patch);
        const list = await TrackingSummaryService.listTrackedRepos();
        const updated = list.repos.find(item => item.id === row.id);
        return toolJsonResult({ repo: updated });
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'refresh_tracked_releases',
    {
      title: 'Refresh Tracked Releases',
      description: 'Trigger an on-demand GitHub release refresh for programmatically tracked repositories using the stored OAuth token (rate-limit guarded, oldest-fetched first).',
      inputSchema: {
        repos: z.array(z.string()).max(50).optional().describe('Optional specific owner/repo slugs to refresh; omit to refresh oldest-fetched repos.'),
        limit: z.number().int().min(1).max(50).optional().describe('Max repositories to refresh in this call (default 10, max 50).'),
        force: z.boolean().optional().describe('Refresh even if fetched within the last 6 hours (default false).')
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      }
    },
    async (args) => {
      try {
        let ids = null;
        if (Array.isArray(args.repos) && args.repos.length > 0) {
          const normalizedSlugs = args.repos.map((slug) => {
            const parsed = normalizeRepoSlug(slug);
            if (!parsed) throw new Error(`Invalid repo "${slug}"; expected "owner/repo"`);
            return parsed.repo;
          });
          const rows = await TrackedRepo.findAll({
            where: { repo: { [Op.in]: normalizedSlugs } },
            attributes: ['id', 'repo']
          });
          ids = rows.map(r => r.id);
          if (ids.length === 0) {
            throw new Error(`None of the requested repositories are currently tracked: ${normalizedSlugs.join(', ')}`);
          }
        }

        const results = await TrackingService.refreshTrackedRepos({
          limit: args.limit ?? 10,
          ids,
          force: args.force === true,
          user
        });
        return toolJsonResult({ results });
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );
}

module.exports = { registerTrackingTools };
