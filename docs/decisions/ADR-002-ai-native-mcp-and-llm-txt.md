---
id: ADR-002
kind: decision
status: current
title: "AI-native MCP server (Streamable HTTP + stdio), dual-tier Bearer token scoping, safe-write defaults, and /llm.txt agent discovery guide"
sources: []
affects: []
supersedes: []
---

# ADR-002: AI-Native MCP Server, Dual-Tier Token Scoping & `/llm.txt` Agent Guide

## Context & Problem

`my-gitstars` already serves two product tracks from one Express container and one PostgreSQL database: a personal GitHub Stars workbench (`Repos`, tags, private notes, READMEs, release notes) and a programmatic open-source release tracker (`/api/tracking/*`, `TrackedRepos`, 7-day supply-chain cooldown, v1 summary envelope from [ADR-001](ADR-001-programmatic-release-tracking-and-cooldown.md)).

AI agents (Claude Desktop, Cursor, Codex, Antigravity, and terminal HTTP agents) need two layers to operate `my-gitstars` reliably without scraping HTML or blowing up context windows:

1. **Discovery & onboarding**: A predictable, zero-secret plain-text guide at `/llm.txt` (and standard alias `/llms.txt`) plus a machine-readable manifest at `/.well-known/mcp.json` that explain endpoints, auth scopes, cooldown semantics, and tool parameters using the deployment's real `APP_URL`.
2. **Deterministic tool execution (MCP)**: A standard Model Context Protocol endpoint (`/mcp`) that covers both the personal Stars workbench and programmatic release tracking while enforcing strict token scope isolation, context-efficient pagination/truncation, and non-destructive write boundaries.

## Decisions & Trade-Offs

### 1. Dual-Tier Bearer Auth & Strict Scope Isolation on `/mcp`

Keep [ADR-001](ADR-001-programmatic-release-tracking-and-cooldown.md)'s boundary intact: `API_BEARER_TOKEN` remains strictly limited to programmatic release tracking and never unlocks personal GitHub stars, private notes, or starred tags.

`backend/src/middleware/mcpAuth.js` authorizes `/mcp` fail-closed (returning `401` with `WWW-Authenticate: Bearer` when unauthenticated) in three tiers:

| Credential | Resolved MCP Scope | Accessible Capabilities |
|---|---|---|
| Browser session (`gitstars.sid`) | `full` (scoped to `req.user.id`) | Personal Stars workbench + Programmatic Release Tracking |
| `Authorization: Bearer <MCP_BEARER_TOKEN>` | `full` (resolved via `TRACKING_GITHUB_USER` or single signed-in user) | Personal Stars workbench + Programmatic Release Tracking |
| `Authorization: Bearer <API_BEARER_TOKEN>` | `tracking` | Programmatic Release Tracking tools/resources/prompts only (Stars tools are not registered) |

- Both `MCP_BEARER_TOKEN` and `API_BEARER_TOKEN` are optional, disabled by default when unset, and compared in constant time via `crypto.timingSafeEqual` (reusing `timingSafeTokenMatch` from `middleware/trackingAuth.js`).
- `User.accessToken` remains strictly server-side and is never serialized in any MCP tool result, resource, prompt, error message, or discovery document.
- Existing REST routes under `/api/repos/*`, `/api/sync*`, `/api/releases/*`, `/api/export`, and `/api/import` remain browser-session-only; `/api/tracking/*` continues accepting session or `API_BEARER_TOKEN`.

### 2. Default Read + Safe-Write Policy with `MCP_READ_ONLY` Override

- **Default (`MCP_READ_ONLY` unset or `false`)**: MCP exposes all read/search tools plus reversible, non-destructive write actions:
  - Tracking safe writes: `upsert_tracked_repos` (`mode: "upsert"` only), `update_tracked_repo`, `refresh_tracked_releases`.
  - Stars safe writes (`full` scope only): `update_star_tags` (add/remove on one repo), `update_star_notes`, `set_star_version`, `trigger_star_sync`.
- **Excluded destructive operations**: Permanent deletions and wide wipes (`DELETE /api/repos/unfollowed`, `mode: "replace"` tracking wipes, global tag deletion across all repos, `DELETE /api/tracking/repos/:id`) are omitted from MCP entirely and remain explicit human/REST actions.
- **Read-only switch (`MCP_READ_ONLY=true`)**: Setting `MCP_READ_ONLY=true` prevents write tools from being registered on `/mcp` and `stdio`, turning the MCP server strictly read-only.

### 3. Transport: Stateless Streamable HTTP on `/mcp` + Shared Local `stdio`

- **Primary remote transport (`/mcp`)**: Mounted directly in the existing Express server using the official `@modelcontextprotocol/sdk` `StreamableHTTPServerTransport` in stateless JSON-response mode (`sessionIdGenerator: undefined`, `enableJsonResponse: true`).
  - Every `POST /mcp` creates a request-scoped `McpServer` wired with only the tools/resources/prompts permitted for that caller's `scope` and `readOnly` state, eliminating cross-session leaks and surviving single-container restarts without stale MCP session IDs.
  - `GET /mcp` and `DELETE /mcp` return `405 Method Not Allowed` with `Allow: POST` (standard Streamable HTTP stateless behavior) after authentication.
- **Secondary local transport (`stdio`)**: `backend/src/mcp/stdio.js` (`npm run mcp:stdio`) wraps the exact same `createMcpServer()` factory over `StdioServerTransport` for local desktop agents with direct database access, logging diagnostics to `stderr` only.

### 4. Context-Budget Engineering for AI-Native Tools

- **Server-side search & compact pagination**: Unlike `GET /api/repos` (which streams every star to the browser SPA), MCP's `search_starred_repos` executes SQL filtering (`query` across name, description, notes, language, tags, topics; tag/language/status filters), enforces bounded pagination (`limit` default `20`, max `100`), and returns compact projections (`notes_excerpt` capped at 240 chars) with `total_matched` and `has_more`.
- **Bounded drill-downs**: `get_repo_readme` truncates long READMEs cleanly (`max_chars` default `12000`, max `40000`) and reuses a per-user 6-hour LRU cache with stale fallback; release changelog tools cap `limit` (default `5`, max `30`) and `max_body_chars` (default `2000`, max `12000`) with explicit truncation flags and GitHub release URLs.
- **Structured outputs & MCP annotations**: Every tool sets MCP `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) and returns both human-readable JSON text and `structuredContent`.

### 5. Public Origin-Aware Discovery: `/llm.txt`, `/llms.txt`, and `/.well-known/mcp.json`

- `GET /llm.txt` (primary) and `GET /llms.txt` (standard plural alias) serve the same dynamic Markdown guide rendered by pure module `backend/src/lib/llmGuide.js`.
- URLs derive from `APP_URL` (falling back to the request origin), and the guide reports live non-secret instance posture (default cooldown days, whether Bearer auth is configured, whether `MCP_READ_ONLY` is active) alongside MCP client config snippets, tool/resource/prompt catalogs, the 5-state `upgrade_status` table, and `curl` JSON-RPC / REST examples.
- `GET /.well-known/mcp.json` exposes a lightweight JSON discovery manifest pointing to `/mcp` and `/llm.txt`.
- `/` and `/api/health` include HTTP `Link` headers pointing to `/llm.txt` and `/.well-known/mcp.json`.

## Expectation & Falsification Conditions

- **Expectation**:
  1. Unauthenticated requests to `/mcp` fail closed with `401`; `API_BEARER_TOKEN` exposes only programmatic tracking tools (`get_release_summary`, `list_tracked_repos`, etc.) and never exposes or accesses personal Stars; `MCP_BEARER_TOKEN` unlocks full workbench tools for the resolved user; `MCP_READ_ONLY=true` removes all write tools.
  2. Real MCP clients (`@modelcontextprotocol/sdk` `Client` + `StreamableHTTPClientTransport`) complete initialize, `tools/list`, `tools/call`, `resources/list`, `resources/read`, and `prompts/get` against `POST /mcp` backed by real PostgreSQL with 0 skipped tests.
  3. `/llm.txt`, `/llms.txt`, and `/.well-known/mcp.json` answer `200` publicly without leaking secrets or user data, stay synchronized with the registered MCP catalog from one source of truth, and leave `backend/src/routes/repos.js` untouched.
- **Wrong if**:
  - A caller authenticated with `API_BEARER_TOKEN` can discover or invoke any starred-repository tool or read `Repos` rows.
  - Any MCP response, error payload, or `/llm.txt` document exposes `User.accessToken`, `MCP_BEARER_TOKEN`, or `API_BEARER_TOKEN`.
  - Major MCP clients (Claude Desktop, Cursor, Codex, Antigravity) require stateful `Mcp-Session-Id` tracking or standalone SSE `GET /mcp` streams that stateless JSON-response mode cannot satisfy.
  - A large star list or release changelog overflows client tool-result budgets due to missing pagination or truncation bounds.

*(Record any future expectation violations and their resolution—revise the expectation, correct the phenomenon, or accept with a stronger description—below this line.)*
