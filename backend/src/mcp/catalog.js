/**
 * Single authoritative catalog of MCP server metadata, tools, resources, and prompts.
 *
 * Consumed by both the MCP server modules (`backend/src/mcp/*`) and the public
 * discovery builders (`backend/src/lib/llmGuide.js`) so `/llm.txt`,
 * `/.well-known/mcp.json`, and the live `/mcp` endpoint never drift out of sync.
 */
const pkg = require('../../package.json');

const MCP_SERVER_INFO = {
  name: 'my-gitstars',
  title: 'my-gitstars AI Workbench & Release Tracker',
  version: pkg.version || '1.0.0'
};

const TRACKING_TOOL_CATALOG = [
  {
    name: 'get_release_summary',
    scope: 'tracking',
    access: 'read',
    summary: 'Return the authoritative v1 release-readiness summary envelope with 7-day cooldown evaluation (latest vs safe versions, upgrade_status, fetch errors).'
  },
  {
    name: 'list_tracked_repos',
    scope: 'tracking',
    access: 'read',
    summary: 'List programmatically tracked repositories with cooldown evaluation, filterable by upgrade_status, source, or keyword, with pagination.'
  },
  {
    name: 'get_tracked_repo_releases',
    scope: 'tracking',
    access: 'read',
    summary: 'Get cooldown evaluation and bounded release changelogs for one tracked repository (by owner/repo or ID); supports optional live refresh.'
  },
  {
    name: 'upsert_tracked_repos',
    scope: 'tracking',
    access: 'write',
    summary: 'Idempotently register or update tracked owner/repo entries and running versions (upsert only; never deletes omitted entries or touches GitHub stars).'
  },
  {
    name: 'update_tracked_repo',
    scope: 'tracking',
    access: 'write',
    summary: 'Update currently_used_version, source, notes, or tags on a single tracked repository (by owner/repo or ID).'
  },
  {
    name: 'refresh_tracked_releases',
    scope: 'tracking',
    access: 'write',
    summary: 'Trigger on-demand upstream GitHub release refresh for tracked repositories using the stored OAuth token (rate-limit guarded).'
  }
];

const STAR_TOOL_CATALOG = [
  {
    name: 'search_starred_repos',
    scope: 'full',
    access: 'read',
    summary: 'Search and filter personal GitHub stars server-side by keyword (name, description, notes, tags, topics, language), tags, language, and flags with compact pagination.'
  },
  {
    name: 'get_starred_repo',
    scope: 'full',
    access: 'read',
    summary: 'Inspect full details of one starred repository (by owner/repo or repo_id), including complete private notes, tags, metadata, and release readiness.'
  },
  {
    name: 'get_star_stats',
    scope: 'full',
    access: 'read',
    summary: 'Return aggregate counts for the starred workspace (followed, unfollowed, updates available, archived, untagged, with notes) plus top tags and languages.'
  },
  {
    name: 'list_star_tags',
    scope: 'full',
    access: 'read',
    summary: 'List custom tags (and optionally GitHub topics and languages) with repository counts across followed stars.'
  },
  {
    name: 'get_starred_repo_releases',
    scope: 'full',
    access: 'read',
    summary: 'Get cooldown evaluation and bounded release changelogs for a starred repository (by owner/repo or repo_id), with optional refresh.'
  },
  {
    name: 'get_starred_release_evaluations',
    scope: 'full',
    access: 'read',
    summary: 'List cooldown-aware release readiness across starred repositories that have cached releases or a selected running version.'
  },
  {
    name: 'get_repo_readme',
    scope: 'full',
    access: 'read',
    summary: 'Fetch raw Markdown README for a repository via the stored GitHub OAuth token (6-hour per-user cache, stale fallback, bounded character limit).'
  },
  {
    name: 'update_star_tags',
    scope: 'full',
    access: 'write',
    summary: 'Add or remove validated custom tags on a single starred repository (by owner/repo or repo_id).'
  },
  {
    name: 'update_star_notes',
    scope: 'full',
    access: 'write',
    summary: 'Save or clear private Markdown notes on a single starred repository (max 20,000 characters).'
  },
  {
    name: 'set_star_version',
    scope: 'full',
    access: 'write',
    summary: 'Set currently_used_version on a starred repository (or null to mark as not in use).'
  },
  {
    name: 'trigger_star_sync',
    scope: 'full',
    access: 'write',
    summary: 'Start a non-destructive background GitHub star sync (serialized by PostgreSQL advisory lock) or report the active sync status.'
  }
];

const MCP_RESOURCE_CATALOG = [
  {
    name: 'agent_guide',
    uri: 'gitstars://guide',
    scope: 'tracking',
    mimeType: 'text/markdown',
    description: 'Live agent usage guide equivalent to GET /llm.txt.'
  },
  {
    name: 'tracking_release_summary',
    uri: 'gitstars://tracking/summary',
    scope: 'tracking',
    mimeType: 'application/json',
    description: 'Live read-only v1 release summary envelope for programmatically tracked repositories.'
  },
  {
    name: 'stars_stats',
    uri: 'gitstars://stars/stats',
    scope: 'full',
    mimeType: 'application/json',
    description: 'Live aggregate statistics, top custom tags, and top languages for the user star workbench.'
  },
  {
    name: 'stars_tags',
    uri: 'gitstars://stars/tags',
    scope: 'full',
    mimeType: 'application/json',
    description: 'Live custom tags, topics, and languages with usage counts across followed stars.'
  }
];

const MCP_PROMPT_CATALOG = [
  {
    name: 'review_safe_upgrades',
    scope: 'tracking',
    description: 'Review cooldown-matured safe upgrades, waiting releases, and unpinned-tag risks across tracked software.'
  },
  {
    name: 'emergency_cve_check',
    scope: 'tracking',
    description: 'Inspect a specific repository with cooldown_days=0 and read its newest release notes for urgent security triage.'
  },
  {
    name: 'triage_starred_repos',
    scope: 'full',
    description: 'Search and organize starred repositories by reviewing descriptions/READMEs and suggesting or applying clean tags and notes.'
  }
];

function getVisibleTools({ scope = 'full', readOnly = false } = {}) {
  const all = scope === 'full'
    ? [...TRACKING_TOOL_CATALOG, ...STAR_TOOL_CATALOG]
    : [...TRACKING_TOOL_CATALOG];
  return readOnly ? all.filter(tool => tool.access === 'read') : all;
}

function getVisibleResources({ scope = 'full' } = {}) {
  return scope === 'full'
    ? [...MCP_RESOURCE_CATALOG]
    : MCP_RESOURCE_CATALOG.filter(res => res.scope === 'tracking');
}

function getVisiblePrompts({ scope = 'full' } = {}) {
  return scope === 'full'
    ? [...MCP_PROMPT_CATALOG]
    : MCP_PROMPT_CATALOG.filter(prompt => prompt.scope === 'tracking');
}

module.exports = {
  MCP_SERVER_INFO,
  TRACKING_TOOL_CATALOG,
  STAR_TOOL_CATALOG,
  MCP_RESOURCE_CATALOG,
  MCP_PROMPT_CATALOG,
  getVisibleTools,
  getVisibleResources,
  getVisiblePrompts
};
