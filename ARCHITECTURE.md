---
id: system.root
name: "my-gitstars"
one_liner: "Single-container, self-hosted GitHub stars workbench and authoritative open-source release tracker backed by Express, PostgreSQL, and a static Vite + React UI."
stage: usable
---

# Architecture Overview

This document gives the five-part architectural map of `my-gitstars`. For detailed backend internals and edge cases, see [docs/architecture.md](docs/architecture.md); for HTTP contracts, see [docs/api.md](docs/api.md); for programmatic tracking and cooldown trade-offs, see [docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md).

## 1. Purpose, Core Promises & Out-of-Scope Boundaries

`my-gitstars` serves self-hosting individuals and small teams along **two equal product tracks** from one container and one PostgreSQL database:

1. **Human-facing GitHub stars and annotations workbench**:
   - GitHub OAuth sign-in, non-destructive star sync (unstarred rows survive without overwriting hand-authored data), shortest-column waterfall Masonry layout, custom tags with boolean filtering, private Markdown notes, README preview against each repository's real default branch, JSON export/import, and copyable release changelogs.
2. **Automation-facing authoritative open-source release tracker**:
   - Closes the loop from software inventory to safe upgrades: accept normalized lowercase `owner/repo` and `currently_used_version` registrations via API without requiring or mutating GitHub stars, refresh upstream releases on the 6-hour scheduler, evaluate upgrade readiness with a configurable supply-chain cooldown window (default 7 days, computing both `latest` and `safe` stable releases with semver normalization and five-state `upgrade_status`), and expose a read-only shared v1 JSON summary (`GET /api/tracking/releases/summary`).
   - Serves downstream consumers—software inventory scripts, fleet version dashboards, notification workflows (webhooks/n8n), and AI agents—strictly as a read-only data source. When a human wants full release notes, version adjustments, or an early security upgrade during cooldown, they return to the `my-gitstars` UI.

### Core Promises

1. **Local data ownership**: All repository snapshots, custom tags, private notes, tracked software records, cached releases, and sessions live in your PostgreSQL database.
2. **Non-destructive sync and isolation**: Star sync preserves hand-authored tags, notes, and version choices even when a repository is unstarred or GitHub returns an empty list; programmatic tracking stays decoupled from GitHub stars.
3. **Supply-chain-aware release readiness**: Evaluates semver upgrades against both immediate (`latest`) and cooldown-matured (`safe`) stable releases while keeping full release metadata and changelogs accessible for urgent manual review.
4. **Single-container, reproducible operation**: One Express process serves both `/api/*` and the static Vite + React app from one origin using pinned container images, with no separate worker or cache server.

### Out-of-Scope Boundaries

`my-gitstars` focuses exclusively on GitHub repository metadata, personal annotations, and release version tracking. It stays generic and self-contained:

- It does not expand into a general tech news or RSS aggregator.
- It does not perform package installation, container rebuilds, or infrastructure orchestration.
- It does not hard-couple to any private operations panel, host inventory daemon, or multi-tenant billing layer.

### Health Constraints

Keep these four structural constraints next to the goals above and adjust them sparingly against those goals:

1. **Zero silent data loss**: Star sync and programmatic tracking never delete user-authored tags, notes, or version selections on transient upstream errors or empty responses.
2. **One authoritative state owner per fact**: Persistent state lives in PostgreSQL via reversible Sequelize migrations; derived upgrade statuses and cooldown windows are computed cleanly from stored releases and an explicit UTC timestamp rather than drifting cached flags.
3. **Strict credential and tenant boundaries**: User GitHub OAuth tokens never leave backend services, every user-owned repository query checks `UserId`, and optional machine Bearer tokens remain disabled by default and scoped only to automation endpoints.
4. **Bounded single-container simplicity**: New capabilities land in focused modules (pure policy libraries, dedicated routers, and clean migrations) without adding external queues, caches, or growing oversized legacy files (`backend/src/routes/repos.js`).

## 2. End-to-End Runtime Flow & Failure Handling

```mermaid
flowchart LR
  Browser["Browser UI (Vite + React Static Build)"] -->|Session Cookie| Express["Express Server (backend/src/index.js)"]
  AutoClient["Automation Clients (Inventory, Dashboards, n8n)"] -->|"Optional API_BEARER_TOKEN"| TrackAuth["Tracking Auth (timingSafeEqual)"]
  AIAgent["AI Agents (Claude, Cursor, Codex, Antigravity)"] -->|"GET /llm.txt & /.well-known/mcp.json"| Discovery["Public AI Discovery (lib/llmGuide.js)"]
  AIAgent -->|"MCP_BEARER_TOKEN / API_BEARER_TOKEN"| McpAuth["MCP Auth (mcpAuth.js)"]
  McpAuth --> McpRoute["Streamable HTTP MCP (/mcp)"]
  McpRoute --> StarService["Star Workbench Service (starWorkbenchService.js)"]
  McpRoute --> TrackRoutes
  TrackAuth --> TrackRoutes["/api/tracking/* Routes"]
  Express --> MW["Middleware + Passport (config/middleware.js, passport.js)"]
  MW --> Routes["Route Guard (config/routes.js)"]
  Routes -->|"/api/health"| Health["DB Ping + Build Check"]
  Routes -->|"/llm.txt, /llms.txt, /.well-known/mcp.json"| Discovery
  Routes -->|"/auth/*"| Auth["GitHub OAuth + Public User Whitelist"]
  Routes -->|"/api/* & /api/releases/*"| Domain["Stars, Tags, Notes & Releases Services"]
  Routes -->|"/api/tracking/*"| TrackAuth
  Routes -->|"/mcp"| McpAuth
  Routes -->|"Unknown /api, /auth, /mcp"| Api404["JSON 404"]
  Routes -->|"Static UI Assets"| Static["frontend/build (404 / 503 Fallback)"]
  TrackRoutes --> Policy["Pure Semver & Cooldown Evaluator (lib/releasePolicy.js)"]
  Sched["In-Process Schedulers (schedulerService.js)"] --> Domain
  Sched -->|"6h Release Refresh"| TrackRoutes
  Domain --> DB[("PostgreSQL (Users, Repos, Releases, TrackedRepos, TrackedReleases, SyncStatuses, Sessions)")]
  StarService --> DB
  TrackRoutes --> DB
  Domain --> GHClient["GitHub Wrapper (githubService.js + config/proxy.js)"]
  StarService --> GHClient
  TrackRoutes --> GHClient
  GHClient -->|HTTPS / Optional Proxy| GitHub["GitHub REST API"]
```

- **Star sync safety**: `POST /api/sync` acquires `pg_advisory_xact_lock(4242, userId)` to prevent duplicate runs, triggers `backgroundSync` in `t.afterCommit`, and marks stalled runs failed after `SYNC_STALE_AFTER_MS`. An empty GitHub star response skips unfollow reconciliation and records a warning in `SyncStatus.error`.
- **Release fetch resilience**: `releaseService.js` caches releases in PostgreSQL (24 h on-demand, 6 h scheduled for tracked repos), drops drafts, prunes deleted releases only within the fetched page window, caps batch runs to protect rate limits, and backs off 30 minutes on errors (`releasesFetchError`) while surfacing failures explicitly.
- **Programmatic tracking & cooldown resilience**: `POST /api/tracking/repos/sync` is idempotent and does not require a live GitHub star. `backend/src/lib/releasePolicy.js` filters drafts and prereleases (both GitHub flags and common tag markers like `-rc`, `-beta`, `-alpha`, `-dev`, `-pre`, `nightly`), strips leading `v` for semver comparison, computes `latest` and cooldown-matured `safe` releases, and `GET /api/tracking/releases/summary` reports per-item `fetch_error` alongside top-level envelope `status` (`ok | partial | stale | failed`).
- **GitHub network and README fallback**: `githubService.js` enforces 30 s timeouts, retries transient 429/5xx/network errors, honors `Retry-After` (capped at 60 s), pauses below 100 remaining rate-limit calls, and rewrites container loopback proxies via `config/proxy.js`. README fetches use a per-user in-process LRU cache (6 h TTL) with stale fallback during GitHub outages.
- **Client error visibility**: `frontend/src/lib/api.ts` throws `ApiError` on every non-2xx response (redirecting to `/` on `401`) so failures appear directly without synthetic fallback data.

## 3. Bounded Subsystems, Interfaces & Forbidden Couplings

| Subsystem | Paths | Narrow Interface | Detailed Reference |
|---|---|---|---|
| **HTTP Boot, Auth & Routing** | `backend/src/index.js`, `config/`, `middleware/auth.js`, `routes/auth.js` | Express app, session middleware, `ensureAuth`, `/auth/*`, `/api/health` | [docs/architecture.md](docs/architecture.md#request-lifecycle) |
| **Repo, Tag, Note & Export API** | `backend/src/routes/repos.js`, `backend/src/lib/tags.js` | `/api/repos*`, `/api/stats`, `/api/tags*`, `/api/export`, `/api/import` | [docs/api.md](docs/api.md#repositories) |
| **Sync, Releases & Schedulers** | `backend/src/routes/sync.js`, `routes/releases.js`, `services/` | `/api/sync*`, `/api/releases/*`, `startSchedulers()` -> `stop()` handle | [docs/architecture.md](docs/architecture.md#star-sync) |
| **Programmatic Tracking & Release Summary** | `middleware/trackingAuth.js`, `lib/releasePolicy.js`, `services/trackingService.js`, `services/trackingSummaryService.js`, `routes/tracking.js` | `POST /api/tracking/repos/sync`, `GET /api/tracking/releases/summary`, `/api/tracking/repos*`, pure semver/cooldown evaluator | [ADR-001](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md) |
| **AI-Native MCP Server & Discovery** | `middleware/mcpAuth.js`, `services/starWorkbenchService.js`, `lib/llmGuide.js`, `mcp/*`, `routes/mcp.js`, `routes/aiDiscovery.js` | Streamable HTTP `POST /mcp`, local `stdio` entrypoint, public `/llm.txt`, `/llms.txt`, `/.well-known/mcp.json`, dual-tier token scoping | [ADR-002](docs/decisions/ADR-002-ai-native-mcp-and-llm-txt.md) |
| **Persistence & Migrations** | `backend/src/models/index.js`, `backend/migrations/` | Sequelize models and reversible `sequelize-cli` migrations | [docs/architecture.md](docs/architecture.md#data-model) |
| **Frontend Shell & Components** | `frontend/src/pages/`, `frontend/src/components/`, `frontend/src/hooks/`, `frontend/src/styles/` | Static MPA routes `/` and `/dashboard/`, shortest-column waterfall Masonry, URL-synced views, on-demand Radix dialogs | [docs/design/DESIGN.md](docs/design/DESIGN.md), [docs/frontend.md](docs/frontend.md#structure) |
| **Frontend Logic & API Client** | `frontend/src/lib/` | Pure filter/expression/masonry/URL-state functions, `types.ts`, `api.ts` | [docs/frontend.md](docs/frontend.md#filtering) |

### Forbidden Couplings

| Forbidden coupling | Why banned | Where enforced |
|---|---|---|
| Returning `User.accessToken` in any HTTP response or log | Exposes user GitHub credentials to browsers and automation clients | `publicUser` whitelist in `backend/src/routes/auth.js` |
| Unscoped `Repo.findByPk(id)` reads without verifying `UserId` | Leaks or mutates another user's private notes and tags | Query scoping in routes and ownership check in `releaseService.js` |
| Programmatic tracking mutating GitHub stars or triggering star unfollow sweeps | Pollutes user stars or risks deleting tracked software records on star sync | Separate `TrackedRepos` / `TrackedReleases` tables and `/api/tracking/*` routes ([ADR-001](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md)) |
| Machine Bearer token accessing non-tracking routes or comparing strings with `===` | Broadens blast radius and leaks timing information | Dedicated `trackingAuth` and `mcpAuth` middleware with `crypto.timingSafeEqual`; `API_BEARER_TOKEN` on `/mcp` is strictly downgraded to tracking-only tools ([ADR-002](docs/decisions/ADR-002-ai-native-mcp-and-llm-txt.md)) |
| Unknown `/api/*`, `/auth/*`, or `/mcp/*` falling through to SPA HTML | Breaks JSON and MCP clients with `200 text/html` responses | API 404 guard before static handler in `config/routes.js` |
| Schema changes via `sequelize.sync()` instead of migrations | Breaks production upgrades and rollback safety | Reversible `backend/migrations/` + CI rollback check |
| Hard-coded colors or unsanitized `style` in README HTML | Breaks theme tokens and lets untrusted READMEs spoof UI | Semantic tokens in `frontend/src/styles/tokens.css`; `rehype-sanitize` in `MarkdownView.tsx` |
| Complex filter or policy logic inside React component closures or Express route handlers | Makes behavior hard to test and verify deterministically | Pure tested modules in `frontend/src/lib/` and `backend/src/lib/` |

## 4. Authoritative State Owners & Hard Invariants

| State or fact | Single authoritative owner | Hard invariant |
|---|---|---|
| Accounts, OAuth tokens, sessions | PostgreSQL `Users` & `Sessions` (`backend/migrations/`, `config/passport.js`) | `accessToken` stays server-side; OAuth `state: true`; allow-listed CORS |
| Starred repos, tags, notes, user versions | PostgreSQL `Repos` (`backend/src/models/index.js`, `backend/migrations/`) | Unique on `(UserId, githubId)`; star sync never deletes rows or overwrites user columns |
| Programmatic tracked repos & releases | PostgreSQL `TrackedRepos` & `TrackedReleases` ([ADR-001](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md)) | Normalized lowercase `owner/repo`; decoupled from `Repos` and GitHub star lists; reversible migration |
| Release cache, cooldown & upgrade status | PostgreSQL `Releases` / `TrackedReleases` + pure `releasePolicy` evaluator | Drafts and prereleases excluded from stable windows; `latest` vs `safe` computed from explicit UTC clock |
| Sync progress & concurrency lock | PostgreSQL `SyncStatuses` + `pg_advisory_xact_lock` (`syncService.js`) | Last completed sync queried from history rather than duplicated |
| Runtime configuration | Environment variables ([.env.example](.env.example), [docs/configuration.md](docs/configuration.md)) | `APP_URL` validated as bare origin; `API_BEARER_TOKEN` disabled by default; required secrets fail fast |
| Shared frontend data shapes | [frontend/src/lib/types.ts](frontend/src/lib/types.ts) (matches [docs/api.md](docs/api.md#objects)) | Strict TypeScript (`tsc --noEmit`) and ESLint enforced on every build |
| Governance policy, decisions & roadmap | [docs-policy.toml](docs-policy.toml), [docs/decisions/](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md), [docs/work.toml](docs/work.toml) | Discipline version, reminder budgets, ADRs, and task states live only in these files |

## 5. Entrypoints & Verification Checks

- **Working rules & legacy debt**: [AGENTS.md](AGENTS.md)
- **Architectural decisions**: [ADR-001](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md), [ADR-002](docs/decisions/ADR-002-ai-native-mcp-and-llm-txt.md)
- **Design system & UI preview**: [docs/design/DESIGN.md](docs/design/DESIGN.md), [docs/design/workbench.md](docs/design/workbench.md)
- **Backend internals & data invariants**: [docs/architecture.md](docs/architecture.md)
- **HTTP API contract**: [docs/api.md](docs/api.md)
- **Frontend structure & theming**: [docs/frontend.md](docs/frontend.md)
- **Operations & configuration**: [docs/configuration.md](docs/configuration.md), [docs/deployment.md](docs/deployment.md), [docs/troubleshooting.md](docs/troubleshooting.md)
- **Roadmap & discipline adoption**: [docs/work.toml](docs/work.toml), [docs/discipline-adoption.md](docs/discipline-adoption.md)
- **Automated gates** (from [docs/development.md](docs/development.md) and [.github/workflows/docker-image.yml](.github/workflows/docker-image.yml)):
  - Frontend: `cd frontend && npm run typecheck && npm run lint && npm test && npm run build`
  - Backend (with PostgreSQL running via `docker compose --profile local-db up -d db`): `cd backend && npm run check && DB_HOST=127.0.0.1 DB_PORT=25432 npm run migrate && DB_HOST=127.0.0.1 DB_PORT=25432 npm test` (0 skipped)
  - Container smoke check: `docker compose --profile local-db up --build` and verify `GET /api/health`
