# my-gitstars

Self-hosted, single-container **GitHub stars workbench and open-source release tracker** backed by Express, PostgreSQL, and a statically built Vite + React + TypeScript + Tailwind + Radix frontend.

`my-gitstars` serves two connected workflows from one PostgreSQL database:

1. **Human stars & annotations workbench**: Sign in with GitHub OAuth, sync your stars non-destructively, browse them in a shortest-column Masonry waterfall layout, organize them with custom tags and boolean queries, keep private Markdown notes, preview READMEs, and inspect copyable release changelogs.
2. **Authoritative open-source release tracker for automation**: Register normalized `owner/repo` software inventories and running versions without requiring or mutating GitHub stars, refresh upstream releases on a 6-hour schedule, evaluate upgrades with a supply-chain cooldown window (default 7 days), and serve a read-only v1 JSON summary (`GET /api/tracking/releases/summary`) for inventory scripts, fleet version dashboards, notification workflows (webhooks/n8n), and AI agents.

Your stars, notes, and release tracking records live in your own PostgreSQL database. Outbound traffic goes only to GitHub.

```
┌──────────────┐     OAuth + REST      ┌──────────┐
│ your browser │ ◄──────────────────►  │  GitHub  │
└──────┬───────┘                       └────▲─────┘
       │  session cookie                    │  stars, releases, READMEs
┌──────▼──────────────────────────────┐     │
│  my-gitstars (one container)        ├─────┘
│  Express API + static Vite React UI │◄──── optional API_BEARER_TOKEN (/api/tracking/*)
└──────┬──────────────────────────────┘       inventory, dashboards, n8n, agents
       │
┌──────▼──────┐
│ PostgreSQL  │  repos, tags, notes, releases, tracked_repos, sessions
└─────────────┘
```

## Scope

`my-gitstars` focuses on GitHub repository metadata, personal annotations, and release version tracking. It stays a generic single-container tool: it is outside scope to act as a general news/RSS aggregator, install packages, rebuild containers, orchestrate infrastructure, or hard-couple to private operations panels.

## Features

### Stars workbench

- **GitHub OAuth sign-in**: No separate accounts or passwords to manage.
- **Non-destructive star sync**: Syncs starred repositories manually or on an hourly schedule without deleting unstarred rows or overwriting tags, notes, or version choices.
- **Shortest-column waterfall Masonry & 100+ tag ergonomics**: Packs variable-height repository cards with zero row-height gaps, outlier length guards, sidebar tag search, searchable tag rename/merge dialog, bulk result-set tagging, and boolean expressions such as `(react OR vue) AND NOT deprecated`.
- **Private Markdown notes**: Stored per repository and included in dashboard search.
- **README preview**: Renders sanitized Markdown (`rehype-sanitize`, no `style`) with images and relative links resolved against each repository's real default branch.
- **Portable JSON backup**: Export and import tags, notes, and version choices as JSON.
- **Light and dark themes**, URL-synced filters/views, and idle-free smart sync progress.

### Programmatic release tracking & supply-chain cooldown

- **Independent `owner/repo` tracking**: Idempotent `POST /api/tracking/repos/sync` registers in-use open-source repositories and running versions without requiring or mutating GitHub stars, covered by the 6-hour release scheduler.
- **Supply-chain cooldown and semver evaluation**: Filters drafts and prereleases, normalizes leading `v`, computes both `latest` and cooldown-matured `safe` stable releases (default 7 days, configurable via `RELEASE_COOLDOWN_DAYS` or `?cooldown_days=N`), and classifies each repo as `upgrade_available`, `cooldown`, `up_to_date`, `latest_tag_risk`, or `unknown` while keeping latest changelogs available for urgent security review.
- **Optional Bearer API token**: Opt-in `API_BEARER_TOKEN` verified in constant time (`crypto.timingSafeEqual`) and scoped strictly to `/api/tracking/*`, preserving session-cookie auth when unset.
- **Unified read-only v1 JSON summary**: `GET /api/tracking/releases/summary` returning a machine-readable envelope (`schema_version: 1`, `domain: "opensource_releases"`) with `latest`/`safe` windows and `upgrade_status`.
- **Reproducible pinned container builds**: Exact stable version tags (`node:22.18.0-alpine3.22`, `postgres:16.16-alpine3.24`) with unprivileged `USER node` execution and `tini` signal forwarding.

### AI-native MCP server & `/llm.txt`

- **Agent discovery (`/llm.txt`, `/llms.txt`, `/.well-known/mcp.json`)**: Public, zero-secret Markdown agent guide and JSON discovery manifest rendered dynamically from `APP_URL`, advertised via HTTP `Link` headers on `/` and `/api/health`.
- **Streamable HTTP MCP (`/mcp`) + local `stdio`**: Stateless JSON-response MCP server built on `@modelcontextprotocol/sdk` exposing 17 context-efficient tools (server-side star search/pagination, README & bounded changelog lookup, release readiness, and safe non-destructive writes), 4 live `gitstars://` resources, and 3 guided prompts.
- **Dual-tier Bearer token isolation**: `MCP_BEARER_TOKEN` unlocks full workbench scope (personal stars + annotations + release tracking); presenting `API_BEARER_TOKEN` to `/mcp` automatically narrows the toolset to programmatic release tracking only. Set `MCP_READ_ONLY=true` to disable all write tools; destructive deletes are never exposed via MCP.

## Quick start

You need Docker, Docker Compose, and a GitHub OAuth app.

**1. Create a GitHub OAuth app** at <https://github.com/settings/developers> -> **New OAuth App**:

| Field | Value |
| --- | --- |
| Homepage URL | `http://localhost:4000` |
| Authorization callback URL | `http://localhost:4000/auth/github/callback` |

When deploying on another origin, set both URLs to match `APP_URL` exactly.

**2. Configure:**

```bash
git clone https://github.com/aaaAlexanderaaa/my-gitstars
cd my-gitstars
cp .env.example .env
```

Fill in `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `SESSION_SECRET` (`openssl rand -hex 32` generates a strong secret).

**3. Run**, with the bundled PostgreSQL container:

```bash
docker compose --profile local-db up --build
```

Or connect to an external PostgreSQL by setting `DB_HOST` and `DB_PORT` in `.env` and omitting the profile:

```bash
docker compose up --build
```

Migrations apply automatically at container start. Open <http://localhost:4000>, sign in, and press **Sync** to import your stars.

```bash
curl http://localhost:4000/api/health   # {"status":"ok","database":"ok",...}
```

## Documentation

| Document | What's in it |
| --- | --- |
| [Architecture Overview](ARCHITECTURE.md) | System scope, health constraints, end-to-end runtime flow, subsystems, and state owners |
| [ADR-001](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md) | Design decisions for programmatic tracking, cooldown policy, Bearer auth, and the v1 summary envelope |
| [ADR-002](docs/decisions/ADR-002-ai-native-mcp-and-llm-txt.md) | Design decisions for the Streamable HTTP + stdio MCP server, dual-tier token scoping, safe-write defaults, and `/llm.txt` |
| [Roadmap (`docs/work.toml`)](docs/work.toml) | Authoritative milestones and task queue |
| [Configuration](docs/configuration.md) | Every environment variable, its default, and what it changes |
| [Deployment](docs/deployment.md) | Docker, reverse proxies and TLS, backups, upgrades, and resource notes |
| [Development](docs/development.md) | Running the two servers locally, project layout, and test suites |
| [Backend Architecture](docs/architecture.md) | Request lifecycle, data model, star sync, and release-tracking pipelines |
| [Frontend](docs/frontend.md) | Vite + React + Tailwind + Radix architecture, waterfall layout, filtering, Markdown rendering, and theming |
| [API Reference](docs/api.md) | Every live HTTP endpoint, its parameters, and its response shape |
| [Troubleshooting](docs/troubleshooting.md) | Symptom -> cause -> fix for common operational failures |
| [Contributing](CONTRIBUTING.md) | Workflow, CI checks, and code conventions |

## Tech stack

- **Frontend** — Vite 6, React 18, TypeScript, Tailwind CSS 4, minimal Radix UI primitives, react-markdown
- **Backend** — Node.js 22, Express, Passport (GitHub), Sequelize, PostgreSQL 16
- **Infrastructure** — Docker, Docker Compose (pinned Alpine images)

The production image is a single container: Express serves the API and the exported frontend from one origin, eliminating CORS complexity and extra runtime processes.

## How your data is handled

- Un-starring a repository on GitHub marks the row unstarred (`is_followed = false`) rather than deleting it, so your tags and notes survive. Find unstarred repositories with the **Unstarred** quick filter, or delete them permanently with the trash button in the header.
- When GitHub returns an empty star list while repositories exist on record, the sync skips unfollow reconciliation and records a warning.
- Your GitHub access token stays in PostgreSQL on the server; `/auth/user` returns only `id`, `githubId`, `username`, `email`, and `avatarUrl`.
- `GET /api/export` downloads all hand-authored data (tags, notes, version choices) as JSON; `POST /api/import` merges it back.

## License

Apache License 2.0 — see [LICENSE](LICENSE).

## Acknowledgments

- [GitHub REST API](https://docs.github.com/en/rest)
- [shadcn/ui](https://ui.shadcn.com/) and [Radix UI](https://www.radix-ui.com/)
- [react-markdown](https://github.com/remarkjs/react-markdown)
