# my-gitstars

Self-hosted, single-container **GitHub stars workbench and open-source release tracker** backed by Express, PostgreSQL, and a statically exported Next.js frontend.

`my-gitstars` serves two connected workflows from one PostgreSQL database:

1. **Human stars & annotations workbench**: Sign in with GitHub OAuth, sync your stars non-destructively, organize them with custom tags and boolean queries, keep private Markdown notes, preview READMEs, and inspect copyable release changelogs.
2. **Authoritative open-source release tracker for automation** *(active roadmap — see [ADR-001](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md) and [docs/work.toml](docs/work.toml))*: Register normalized `owner/repo` software inventories and running versions without requiring or mutating GitHub stars, refresh upstream releases on a 6-hour schedule, evaluate upgrades with a supply-chain cooldown window (default 7 days), and serve a read-only v1 JSON summary for inventory scripts, fleet version dashboards, notification workflows (webhooks/n8n), and AI agents.

Your stars, notes, and release tracking records live in your own PostgreSQL database. Outbound traffic goes only to GitHub.

```
┌──────────────┐     OAuth + REST      ┌──────────┐
│ your browser │ ◄──────────────────►  │  GitHub  │
└──────┬───────┘                       └────▲─────┘
       │  session cookie                    │  stars, releases, READMEs
┌──────▼──────────────────────────────┐     │
│  my-gitstars (one container)        ├─────┘
│  Express API + exported Next.js UI  │◄─ ─ ─ optional Bearer token (planned)
└──────┬──────────────────────────────┘       inventory, dashboards, n8n, agents
       │
┌──────▼──────┐
│ PostgreSQL  │  repos, tags, notes, releases, sessions
└─────────────┘
```

## Scope

`my-gitstars` focuses on GitHub repository metadata, personal annotations, and release version tracking. It stays a generic single-container tool: it is outside scope to act as a general news/RSS aggregator, install packages, rebuild containers, orchestrate infrastructure, or hard-couple to private operations panels.

## Features

### Shipped today (stars workbench & manual release tracking)

- **GitHub OAuth sign-in**: No separate accounts or passwords to manage.
- **Non-destructive star sync**: Syncs starred repositories manually or on an hourly schedule without deleting unstarred rows or overwriting tags, notes, or version choices.
- **Custom tags and boolean filtering**: Bulk apply/remove, global rename/delete, and expressions such as `(react OR vue) AND NOT deprecated`.
- **Private Markdown notes**: Stored per repository and included in dashboard search.
- **README preview**: Renders sanitized Markdown with images and relative links resolved against each repository's real default branch.
- **Release tracking and copyable changelogs**: Pick the version you run, track newer releases on a 6-hour schedule for tagged repositories, and copy multi-release changelogs.
- **Portable JSON backup**: Export and import tags, notes, and version choices as JSON.
- **Light and dark themes**, plus live sync progress.

### In progress (automation release tracking — `M-AUTO-01` & `M-OPS-01`)

- **Programmatic `owner/repo` tracking**: Idempotent registration of in-use open-source repositories and running versions, decoupled from GitHub star lists and covered by the 6-hour release scheduler.
- **Supply-chain cooldown and semver evaluation**: Filters drafts and prereleases, compares normalized semver tags, computes both `latest` and cooldown-matured `safe` stable releases (default 7 days, configurable), and classifies each repo as `upgrade_available`, `cooldown`, `up_to_date`, `latest_tag_risk`, or `unknown` while keeping latest changelogs available for urgent security review.
- **Optional Bearer API token**: Opt-in `API_BEARER_TOKEN` checked in constant time (`crypto.timingSafeEqual`) for automation clients while preserving session-cookie auth.
- **Unified read-only v1 JSON summary**: `GET /api/tracking/releases/summary` returning a machine-readable envelope (`schema_version: 1`, `domain: "opensource_releases"`) with `latest`/`safe` windows and `upgrade_status`.
- **Reproducible pinned container builds**: Exact stable version tags for base and service images while preserving unprivileged `USER node` execution and `tini` signal forwarding.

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
| [ADR-001](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md) | Design decisions and open options for programmatic tracking, cooldown policy, Bearer auth, and the v1 summary envelope |
| [Roadmap (`docs/work.toml`)](docs/work.toml) | Authoritative milestones and task queue |
| [Configuration](docs/configuration.md) | Every environment variable, its default, and what it changes |
| [Deployment](docs/deployment.md) | Docker, reverse proxies and TLS, backups, upgrades, and resource notes |
| [Development](docs/development.md) | Running the two servers locally, project layout, and test suites |
| [Backend Architecture](docs/architecture.md) | Request lifecycle, data model, star sync, and release-tracking pipelines |
| [Frontend](docs/frontend.md) | Next.js app structure, state, filtering, Markdown rendering, and theming |
| [API Reference](docs/api.md) | Every live HTTP endpoint, its parameters, and its response shape |
| [Troubleshooting](docs/troubleshooting.md) | Symptom -> cause -> fix for common operational failures |
| [Contributing](CONTRIBUTING.md) | Workflow, CI checks, and code conventions |

## Tech stack

- **Frontend** — Next.js 14 (App Router, static export), TypeScript, Tailwind CSS, shadcn/ui, react-markdown
- **Backend** — Node.js 20, Express, Passport (GitHub), Sequelize, PostgreSQL
- **Infrastructure** — Docker, Docker Compose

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
