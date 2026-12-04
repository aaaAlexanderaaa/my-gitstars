/**
 * Pure builder for `/llm.txt` (and `/llms.txt` alias) and `/.well-known/mcp.json`.
 *
 * Kept free of database queries and secret values. Derives tool, resource, and prompt
 * listings directly from `backend/src/mcp/catalog.js` so discovery documents and live
 * MCP endpoints share a single source of truth.
 */
const {
  MCP_SERVER_INFO,
  TRACKING_TOOL_CATALOG,
  STAR_TOOL_CATALOG,
  MCP_RESOURCE_CATALOG,
  MCP_PROMPT_CATALOG,
  getVisibleTools
} = require('../mcp/catalog');
const { getDefaultCooldownDays } = require('./releasePolicy');
const { getMcpAuthPosture } = require('../middleware/mcpAuth');

function normalizeOrigin(origin) {
  if (typeof origin !== 'string' || !origin.trim()) return null;
  return origin.trim().replace(/\/+$/, '');
}

/**
 * Resolve the canonical public origin for absolute links in `/llm.txt` and discovery manifests.
 * Prefers configured `APP_URL`, falling back to the incoming HTTP request's protocol + host.
 */
function resolveBaseUrl(req, env = process.env) {
  const configured = normalizeOrigin(env && env.APP_URL);
  if (configured) return configured;

  if (req && typeof req.get === 'function') {
    const host = req.get('host');
    if (host) {
      const proto = req.protocol || 'http';
      return `${proto}://${host}`.replace(/\/+$/, '');
    }
  }
  const port = (env && env.PORT) || 4000;
  return `http://localhost:${port}`;
}

function formatToolLines(tools, readOnly) {
  const visible = readOnly ? tools.filter(tool => tool.access === 'read') : tools;
  return visible.map((tool) => {
    const badge = tool.access === 'read' ? 'read' : 'safe-write';
    return `- \`${tool.name}\` (${badge}): ${tool.summary}`;
  }).join('\n');
}

function renderLlmTxt(options = {}) {
  const env = options.env || process.env;
  const baseUrl = normalizeOrigin(options.baseUrl) || resolveBaseUrl(null, env);
  const auth = options.authPosture || getMcpAuthPosture(env);
  const cooldownDays = Number.isInteger(options.cooldownDays)
    ? options.cooldownDays
    : getDefaultCooldownDays(env);

  const authSummary = [];
  if (auth.mcpBearerConfigured) authSummary.push('`MCP_BEARER_TOKEN` enabled (full scope)');
  if (auth.trackingBearerConfigured) authSummary.push('`API_BEARER_TOKEN` enabled (tracking scope)');
  if (authSummary.length === 0) authSummary.push('Bearer tokens disabled (browser session cookie only)');

  const writeModeLabel = auth.readOnly
    ? 'read-only (`MCP_READ_ONLY=true`; write tools disabled)'
    : 'read + safe-write (destructive deletes excluded; set `MCP_READ_ONLY=true` to lock read-only)';

  const trackingToolList = formatToolLines(TRACKING_TOOL_CATALOG, auth.readOnly);
  const starToolList = formatToolLines(STAR_TOOL_CATALOG, auth.readOnly);

  const resourceLines = MCP_RESOURCE_CATALOG
    .map(res => `- \`${res.uri}\` (${res.scope} scope, \`${res.mimeType}\`): ${res.description}`)
    .join('\n');

  const promptLines = MCP_PROMPT_CATALOG
    .map(prompt => `- \`${prompt.name}\` (${prompt.scope} scope): ${prompt.description}`)
    .join('\n');

  return [
    `# ${MCP_SERVER_INFO.name}`,
    '',
    `> Self-hosted GitHub stars workbench and authoritative open-source release tracker with a ${cooldownDays}-day supply-chain cooldown window. Connects to AI agents over Streamable HTTP MCP (\`${baseUrl}/mcp\`) and exposes a read-only release summary REST API (\`${baseUrl}/api/tracking/releases/summary\`).`,
    '',
    '## Instance Overview',
    '',
    `- **Base URL**: ${baseUrl}`,
    `- **MCP Endpoint (Streamable HTTP)**: ${baseUrl}/mcp`,
    `- **MCP Discovery Manifest**: ${baseUrl}/.well-known/mcp.json`,
    `- **Health Check**: ${baseUrl}/api/health`,
    `- **Default Release Cooldown**: ${cooldownDays} days (override per call with \`cooldown_days=0\` for urgent CVE review)`,
    `- **Bearer Auth Status**: ${authSummary.join('; ')}`,
    `- **MCP Write Policy**: ${writeModeLabel}`,
    '',
    '## Connect via MCP (Recommended)',
    '',
    'This server speaks the Model Context Protocol (MCP) Streamable HTTP transport in stateless JSON-response mode on `POST /mcp`. Every request is self-contained, so container restarts never break an active agent.',
    '',
    '### Client Configuration Snippet',
    '',
    'Use `MCP_BEARER_TOKEN` for full workbench access (personal stars + annotations + release tracking), or `API_BEARER_TOKEN` for programmatic release tracking only:',
    '',
    '```json',
    '{',
    '  "mcpServers": {',
    '    "my-gitstars": {',
    `      "url": "${baseUrl}/mcp",`,
    '      "headers": {',
    '        "Authorization": "Bearer ${MCP_BEARER_TOKEN}"',
    '      }',
    '    }',
    '  }',
    '}',
    '```',
    '',
    '### Direct HTTP / `curl` Fallback (No Native MCP Client)',
    '',
    'Agents with shell/HTTP access can invoke `/mcp` directly using JSON-RPC 2.0. Always include `Content-Type: application/json` and `Accept: application/json, text/event-stream`:',
    '',
    '```bash',
    '# List available tools for your token scope',
    `curl -sS -X POST "${baseUrl}/mcp" \\`,
    '  -H "Authorization: Bearer $MCP_BEARER_TOKEN" \\',
    '  -H "Content-Type: application/json" \\',
    '  -H "Accept: application/json, text/event-stream" \\',
    '  -d \'{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\'',
    '',
    '# Call a tool (example: check safe upgrades with cooldown items included)',
    `curl -sS -X POST "${baseUrl}/mcp" \\`,
    '  -H "Authorization: Bearer $MCP_BEARER_TOKEN" \\',
    '  -H "Content-Type: application/json" \\',
    '  -H "Accept: application/json, text/event-stream" \\',
    '  -d \'{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_release_summary","arguments":{"updates_only":true,"include_cooldown":true}}}\'',
    '```',
    '',
    'For local desktop agents with direct database access, a matching stdio server is available via `cd backend && npm run mcp:stdio`.',
    '',
    '## Authentication & Scope Boundaries',
    '',
    '| Credential | `/mcp` Scope | REST Access |',
    '| --- | --- | --- |',
    '| `Authorization: Bearer <MCP_BEARER_TOKEN>` | `full` (Stars + Annotations + Release Tracking) | `/mcp` only |',
    '| `Authorization: Bearer <API_BEARER_TOKEN>` | `tracking` (Programmatic Release Tracking only) | `/api/tracking/*` and `/mcp` (tracking tools only) |',
    '| Session cookie (`gitstars.sid`) | `full` (scoped to signed-in GitHub user) | Full Web UI & API |',
    '',
    '- Unauthenticated requests to `/mcp` return `401 Unauthorized` (`WWW-Authenticate: Bearer`).',
    '- `API_BEARER_TOKEN` never exposes or accesses personal GitHub stars, private notes, or starred tags.',
    '- GitHub OAuth access tokens (`User.accessToken`) remain strictly server-side and are never returned by any tool, resource, or endpoint.',
    '- Destructive operations (purging unfollowed stars, `mode: "replace"` bulk wipes, global tag deletion, deleting tracked rows) are omitted from MCP and remain explicit Web UI or REST actions.',
    '',
    '## MCP Tools',
    '',
    '### Programmatic Release Tracking (`tracking` and `full` scopes)',
    '',
    trackingToolList,
    '',
    '### Personal Stars & Annotations Workbench (`full` scope only)',
    '',
    starToolList,
    '',
    '### Context-Efficiency Guidelines for Agents',
    '',
    '1. For upgrade monitoring, call `get_release_summary` with `updates_only: true` and `include_cooldown: true` before fetching individual changelogs.',
    '2. For star discovery, start with `get_star_stats` or `search_starred_repos` using targeted `query`/`tags`/`language` filters and small `limit` (default `20`), then drill down via `get_starred_repo` or `get_repo_readme`.',
    '3. Release changelogs and READMEs are automatically bounded (`max_body_chars`, `max_chars`) with explicit truncation indicators and upstream GitHub URLs.',
    '4. Prefer passing normalized `"owner/repo"` slugs over looking up numeric IDs.',
    '',
    '## MCP Resources',
    '',
    resourceLines,
    '',
    '## MCP Prompts',
    '',
    promptLines,
    '',
    '## Release Cooldown Policy & `upgrade_status` States',
    '',
    `Stable releases exclude drafts, GitHub prereleases, and prerelease tag markers (\`-rc\`, \`-beta\`, \`-alpha\`, \`-dev\`, \`-pre\`, \`nightly\`, \`edge\`). Every evaluated item reports both \`latest\` (newest stable release) and \`safe\` (newest stable release aged >= \`cooldown_days\`, default ${cooldownDays}).`,
    '',
    '| `upgrade_status` | `update_available` | Meaning & Recommended Agent Action |',
    '| --- | --- | --- |',
    '| `upgrade_available` | `true` | `safe` > running version. Cleared the cooldown window; inspect changelog and recommend upgrading to `safe_version`. |',
    '| `cooldown` | `false` | `latest` > running version, but still younger than `cooldown_days`. Wait unless responding to a CVE (inspect `latest` changelog or pass `cooldown_days=0`). |',
    '| `up_to_date` | `false` | Running version >= `latest`. No action needed. |',
    '| `latest_tag_risk` | `false` | Running an unpinned moving tag (`latest`, `:latest`, `main`, `edge`, `nightly`, `stable`). Recommend pinning to `safe_version`. |',
    '| `unknown` | `false` | No releases fetched yet, or running version is missing/non-semver. Check `fetch_error` or refresh releases. |',
    '',
    '## HTTP REST API Quick Reference',
    '',
    '| Method & Path | Auth | Purpose |',
    '| --- | --- | --- |',
    '| `GET /api/health` | Public | Database connectivity, frontend build status, and uptime |',
    '| `GET /api/tracking/releases/summary` | `API_BEARER_TOKEN` or session | Read-only v1 JSON envelope (`?updates_only=true&include_cooldown=true&cooldown_days=7&repo=owner/repo`) |',
    '| `POST /api/tracking/repos/sync` | `API_BEARER_TOKEN` or session | Idempotent batch sync of `{ repo, currently_used_version, source?, notes?, tags? }` |',
    '| `GET /api/tracking/repos` | `API_BEARER_TOKEN` or session | Full tracked repositories list with GitHub metadata and cooldown status |',
    '| `GET /api/tracking/repos/:id/releases` | `API_BEARER_TOKEN` or session | Cached release changelogs for one tracked repo (`?refresh=true` for live GitHub fetch) |',
    '| `POST /api/tracking/refresh` | `API_BEARER_TOKEN` or session | On-demand release refresh for tracked repos (`{ limit, ids, force }`) |',
    '',
    'Note: Personal star endpoints (`/api/repos*`, `/api/sync*`, `/api/releases/*`, `/api/export`, `/api/import`) require a browser session cookie; AI agents should access personal stars through `/mcp` with `MCP_BEARER_TOKEN`.',
    '',
    '## Error Handling',
    '',
    '- `401 Unauthorized`: Missing/invalid Bearer token, or Bearer auth is disabled on this server.',
    '- `405 Method Not Allowed` on `/mcp`: Stateless `/mcp` accepts `POST` JSON-RPC requests only (no standalone `GET` SSE stream).',
    '- `406 Not Acceptable` on `/mcp`: Request omitted `Accept: application/json, text/event-stream`.',
    '- `502 Bad Gateway`: Upstream GitHub API returned an error or repository was not found.',
    '- `503 Service Unavailable`: Database is unreachable, or no GitHub OAuth user has signed in yet to provide a GitHub API token for live refreshes.',
    '',
    '## Optional',
    '',
    `- [MCP Discovery Manifest](${baseUrl}/.well-known/mcp.json): Machine-readable MCP endpoint, auth scopes, and tool/resource/prompt catalog`,
    `- [Standard llms.txt Alias](${baseUrl}/llms.txt): Identical copy of this guide at the plural \`/llms.txt\` path`,
    `- [Health Endpoint](${baseUrl}/api/health): Runtime database and static frontend readiness check`,
    ''
  ].join('\n');
}

function buildMcpDiscoveryManifest(options = {}) {
  const env = options.env || process.env;
  const baseUrl = normalizeOrigin(options.baseUrl) || resolveBaseUrl(null, env);
  const auth = options.authPosture || getMcpAuthPosture(env);
  const cooldownDays = Number.isInteger(options.cooldownDays)
    ? options.cooldownDays
    : getDefaultCooldownDays(env);

  return {
    schema_version: 1,
    name: MCP_SERVER_INFO.name,
    title: MCP_SERVER_INFO.title,
    version: MCP_SERVER_INFO.version,
    description: 'Self-hosted GitHub stars workbench and authoritative open-source release tracker with supply-chain cooldown policy.',
    documentation: `${baseUrl}/llm.txt`,
    llms_txt: `${baseUrl}/llms.txt`,
    transport: {
      type: 'streamable-http',
      endpoint: `${baseUrl}/mcp`,
      method: 'POST',
      stateless: true,
      response_mode: 'json',
      required_headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream'
      }
    },
    authentication: {
      required: true,
      schemes: ['bearer', 'session_cookie'],
      scopes: {
        full: {
          env_var: 'MCP_BEARER_TOKEN',
          enabled: auth.mcpBearerConfigured,
          description: 'Full workbench access: personal GitHub stars, tags, notes, READMEs, releases, and programmatic tracking.'
        },
        tracking: {
          env_var: 'API_BEARER_TOKEN',
          enabled: auth.trackingBearerConfigured,
          description: 'Programmatic release tracking only (TrackedRepos, 7-day cooldown summaries, changelogs, sync/refresh).'
        }
      }
    },
    policy: {
      read_only: auth.readOnly,
      destructive_tools_enabled: false,
      default_cooldown_days: cooldownDays
    },
    capabilities: {
      tools: getVisibleTools({ scope: 'full', readOnly: auth.readOnly }).map(t => ({
        name: t.name,
        scope: t.scope,
        access: t.access
      })),
      resources: MCP_RESOURCE_CATALOG.map(r => ({
        uri: r.uri,
        scope: r.scope,
        mimeType: r.mimeType
      })),
      prompts: MCP_PROMPT_CATALOG.map(p => ({
        name: p.name,
        scope: p.scope
      }))
    }
  };
}

module.exports = {
  resolveBaseUrl,
  renderLlmTxt,
  buildMcpDiscoveryManifest
};
