/**
 * MCP tools for the Personal GitHub Stars & Annotations Workbench (`Repos`, `Releases`, README).
 *
 * Registered ONLY when the caller's MCP auth scope is `'full'` (browser session or
 * `MCP_BEARER_TOKEN`). Never registered for `API_BEARER_TOKEN` callers, preserving
 * ADR-001's strict boundary between programmatic tracking and personal stars.
 */
const { z } = require('zod');
const StarWorkbenchService = require('../services/starWorkbenchService');
const SyncService = require('../services/syncService');
const { parseCooldownDaysParam } = require('../lib/releasePolicy');
const {
  toolJsonResult,
  toolErrorResult,
  resolveScopedUser
} = require('./formatters');

const SORT_FIELDS = [
  'starredAt',
  'stargazersCount',
  'name',
  'fullName',
  'forksCount',
  'pushedAt',
  'githubUpdatedAt'
];

function registerStarTools(server, context) {
  const { readOnly = false } = context;

  server.registerTool(
    'search_starred_repos',
    {
      title: 'Search Starred Repositories',
      description: 'Search and filter personal GitHub stars server-side with compact pagination. Prefer narrow queries and small limits (default 20) to keep context compact, then drill into specific repos with get_starred_repo or get_repo_readme.',
      inputSchema: {
        query: z.string().optional().describe('Case-insensitive search across full_name, description, private notes, custom tags, topics, and language.'),
        tags: z.array(z.string()).max(20).optional().describe('Filter repos matching any of these custom tags, topics, or languages.'),
        language: z.string().optional().describe('Filter by primary language (case-insensitive exact match, e.g. "Rust", "TypeScript").'),
        has_notes: z.boolean().optional().describe('Filter by whether the repo has private notes.'),
        update_available: z.boolean().optional().describe('Filter by whether a newer version is flagged.'),
        archived: z.boolean().optional().describe('Filter by archived status.'),
        fork: z.boolean().optional().describe('Filter by fork status.'),
        include_unfollowed: z.boolean().optional().describe('Include repositories previously un-starred on GitHub (default false).'),
        only_unfollowed: z.boolean().optional().describe('Return only un-starred repositories kept for their notes/tags (default false).'),
        sort: z.enum(SORT_FIELDS).optional().describe('Sort field (default "starredAt").'),
        order: z.enum(['asc', 'desc']).optional().describe('Sort direction (default "desc").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum items per page (default 20, max 100).'),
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
        const user = await resolveScopedUser(context);
        const result = await StarWorkbenchService.searchStars(user.id, {
          query: args.query,
          tags: args.tags,
          language: args.language,
          hasNotes: args.has_notes,
          updateAvailable: args.update_available,
          archived: args.archived,
          fork: args.fork,
          includeUnfollowed: args.include_unfollowed,
          onlyUnfollowed: args.only_unfollowed,
          sort: args.sort,
          order: args.order,
          limit: args.limit,
          offset: args.offset
        });
        return toolJsonResult(result);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'get_starred_repo',
    {
      title: 'Get Starred Repository Details',
      description: 'Return full metadata, complete private notes, custom tags, topics, and cooldown-evaluated release readiness for one starred repository.',
      inputSchema: {
        repo: z.string().optional().describe('Repository slug in "owner/name" format (case-insensitive).'),
        repo_id: z.number().int().positive().optional().describe('Internal numeric Repo ID (alternative to repo).'),
        cooldown_days: z.number().int().min(0).max(3650).optional().describe('Override cooldown days for release evaluation.')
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
        const user = await resolveScopedUser(context);
        const detail = await StarWorkbenchService.getStarDetail(user.id, {
          repoId: args.repo_id,
          repoSlug: args.repo,
          cooldownDays: cooldown.value
        });
        return toolJsonResult(detail);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'get_star_stats',
    {
      title: 'Get Starred Workspace Statistics',
      description: 'Return aggregate repository counts (followed, unfollowed, updates available, archived, untagged, with notes) plus top custom tags and languages.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async () => {
      try {
        const user = await resolveScopedUser(context);
        const stats = await StarWorkbenchService.getStarStats(user.id);
        return toolJsonResult(stats);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'list_star_tags',
    {
      title: 'List Starred Repository Tags',
      description: 'List custom tags (and optionally GitHub topics and languages) sorted by repository count across followed stars.',
      inputSchema: {
        include_topics_and_languages: z.boolean().optional().describe('Also include GitHub topics and primary languages with counts (default false).'),
        limit: z.number().int().min(1).max(500).optional().describe('Max entries per list (default 100).')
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
        const user = await resolveScopedUser(context);
        const result = await StarWorkbenchService.listTags(user.id, {
          includeTopicsAndLanguages: args.include_topics_and_languages === true,
          limit: args.limit
        });
        return toolJsonResult(result);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'get_starred_repo_releases',
    {
      title: 'Get Starred Repository Releases',
      description: 'Fetch cooldown evaluation and bounded release changelogs for a starred repository. Set refresh=true to pull fresh releases from GitHub.',
      inputSchema: {
        repo: z.string().optional().describe('Repository slug in "owner/name" format.'),
        repo_id: z.number().int().positive().optional().describe('Internal numeric Repo ID.'),
        refresh: z.boolean().optional().describe('Force refresh from GitHub API (default false).'),
        cooldown_days: z.number().int().min(0).max(3650).optional().describe('Override cooldown days.'),
        limit: z.number().int().min(1).max(30).optional().describe('Max releases to return (default 5, max 30).'),
        max_body_chars: z.number().int().min(200).max(12000).optional().describe('Truncate each changelog body to this many characters (default 2000).')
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
        const user = await resolveScopedUser(context);
        const result = await StarWorkbenchService.getStarReleases(user.id, user, {
          repoId: args.repo_id,
          repoSlug: args.repo,
          refresh: args.refresh === true,
          cooldownDays: cooldown.value,
          limit: args.limit,
          maxBodyChars: args.max_body_chars
        });
        return toolJsonResult(result);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'get_starred_release_evaluations',
    {
      title: 'Get Starred Release Cooldown Evaluations',
      description: 'Evaluate cooldown-aware release readiness across starred repositories that have cached releases or a selected running version.',
      inputSchema: {
        updates_only: z.boolean().optional().describe('Return only upgrade_available and latest_tag_risk repos (plus cooldown when include_cooldown is true).'),
        include_cooldown: z.boolean().optional().describe('Include cooldown items when updates_only is true.'),
        cooldown_days: z.number().int().min(0).max(3650).optional().describe('Override default cooldown window in days.'),
        limit: z.number().int().min(1).max(200).optional().describe('Maximum evaluated items to return (default 50).')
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
        const user = await resolveScopedUser(context);
        const result = await StarWorkbenchService.listStarReleaseEvaluations(user.id, {
          updatesOnly: args.updates_only === true,
          includeCooldown: args.include_cooldown === true,
          cooldownDays: cooldown.value,
          limit: args.limit
        });
        return toolJsonResult(result);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'get_repo_readme',
    {
      title: 'Get Repository README',
      description: 'Fetch raw Markdown README content for a GitHub repository via the stored OAuth token (6-hour per-user cache, stale fallback, bounded length).',
      inputSchema: {
        repo: z.string().optional().describe('GitHub repository slug in "owner/name" format.'),
        repo_id: z.number().int().positive().optional().describe('Internal numeric Repo ID (alternative to repo).'),
        max_chars: z.number().int().min(500).max(40000).optional().describe('Maximum characters to return (default 12000, max 40000).'),
        refresh: z.boolean().optional().describe('Bypass the 6-hour README cache (default false).')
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
        const user = await resolveScopedUser(context);
        const result = await StarWorkbenchService.getRepoReadme(user, {
          repoId: args.repo_id,
          repoSlug: args.repo,
          maxChars: args.max_chars,
          refresh: args.refresh === true
        });
        return toolJsonResult(result);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  if (readOnly) return;

  server.registerTool(
    'update_star_tags',
    {
      title: 'Update Starred Repository Tags',
      description: 'Add or remove validated custom tags on one starred repository (non-destructive; tags match ^[\\w.-]+$, max 50 chars each, max 100 tags per repo).',
      inputSchema: {
        repo: z.string().optional().describe('Repository slug in "owner/name" format.'),
        repo_id: z.number().int().positive().optional().describe('Internal numeric Repo ID.'),
        tags: z.array(z.string()).min(1).max(50).describe('One or more tags to add or remove.'),
        action: z.enum(['add', 'remove']).optional().describe('"add" (default) or "remove".')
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
        const user = await resolveScopedUser(context);
        const result = await StarWorkbenchService.updateStarTags(user.id, {
          repoId: args.repo_id,
          repoSlug: args.repo,
          tags: args.tags,
          action: args.action || 'add'
        });
        return toolJsonResult(result);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'update_star_notes',
    {
      title: 'Update Starred Repository Notes',
      description: 'Save or clear private Markdown notes on one starred repository (max 20,000 characters; pass null or empty string to clear).',
      inputSchema: {
        repo: z.string().optional().describe('Repository slug in "owner/name" format.'),
        repo_id: z.number().int().positive().optional().describe('Internal numeric Repo ID.'),
        notes: z.string().nullable().describe('Markdown notes text, or null to clear.')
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
        const user = await resolveScopedUser(context);
        const result = await StarWorkbenchService.updateStarNotes(user.id, {
          repoId: args.repo_id,
          repoSlug: args.repo,
          notes: args.notes
        });
        return toolJsonResult(result);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'set_star_version',
    {
      title: 'Set Starred Repository Running Version',
      description: 'Set currently_used_version on a starred repository to a known release tag, or null to mark as "not using" and suppress update alerts.',
      inputSchema: {
        repo: z.string().optional().describe('Repository slug in "owner/name" format.'),
        repo_id: z.number().int().positive().optional().describe('Internal numeric Repo ID.'),
        version: z.string().nullable().describe('Exact release tag name (e.g. "v2.1.0"), or null for "not using".')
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
        const user = await resolveScopedUser(context);
        const result = await StarWorkbenchService.updateStarVersion(user.id, {
          repoId: args.repo_id,
          repoSlug: args.repo,
          version: args.version
        });
        return toolJsonResult(result);
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );

  server.registerTool(
    'trigger_star_sync',
    {
      title: 'Trigger Background Star Sync',
      description: 'Start a non-destructive background GitHub star sync for the resolved user (serialized by PostgreSQL advisory lock; un-starred repos are marked is_followed=false without losing tags or notes).',
      inputSchema: {},
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async () => {
      try {
        const user = await resolveScopedUser(context);
        const result = await SyncService.syncUserStars(user.id);
        const status = result.syncStatus ? result.syncStatus.get({ plain: true }) : null;
        return toolJsonResult({
          started: Boolean(result.started),
          status
        });
      } catch (error) {
        return toolErrorResult(error);
      }
    }
  );
}

module.exports = { registerStarTools };
