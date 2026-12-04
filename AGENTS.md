# Repository Working Agreement

`my-gitstars` is a single-container, self-hosted GitHub stars workbench and authoritative open-source release tracker served by one Express API, PostgreSQL, and a statically built SPA frontend. This repository adopts the engineering discipline from `template-project`; the authoritative `discipline_version`, `[adoption].stage`, `[project].default_stage`, collaboration mode, and reminder budgets live in [docs-policy.toml](docs-policy.toml) (see [docs/discipline-adoption.md](docs/discipline-adoption.md)).

## 1. Priority Order

Apply these priorities in order whenever requirements pull against each other:

1. **Data safety and the requested outcome**: Protect user stars, tags, notes, version choices, tracked-repository records, and credentials, and deliver working behavior. Local checklists, opportunistic side fixes, or mechanical subtraction never replace the stated goal.
2. **Shared vocabulary and single source of truth**: Keep one authoritative owner for every persisted schema, API shape, config setting, decision, design system, and documentation fact.
3. **Clear module boundaries, plain prose, and layered styles**: Keep each module centered on its primary promise, place reusable frontend logic in pure modules, isolate styles into layered semantic tokens (`tokens.css` -> layout shell -> component-scoped styles), and state documentation rules positively in plain English.
4. **Real-path verification**: Run real checks against PostgreSQL, HTTP endpoints, rendered live browsers across viewports, and container builds matched to the `usable` stage and `interactive` collaboration mode.
5. **Documentation, work-queue sync & active-workspace hygiene**: Update [docs/work.toml](docs/work.toml), [ARCHITECTURE.md](ARCHITECTURE.md), [docs/decisions/](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md), [docs/design/DESIGN.md](docs/design/DESIGN.md), [docs/api.md](docs/api.md), or [docs/configuration.md](docs/configuration.md) when behavior or design decisions change, and clear superseded early trade-offs or obsolete specs out of active paths (leaving full history to `git`).

## 2. Three-Perspective Judgment, Authority Boundary & Expectations

Before changing code or architecture, think from three roles at once:

- **Executor**: Separate settled invariants (below and in [docs/architecture.md](docs/architecture.md#invariants-worth-protecting)) from open product choices. Follow settled rules directly; propose a change only with concrete evidence and plain trade-offs.
- **Collaborator**: Check outside prior art first (survey mature tools/patterns and reuse when they solve the need cleanly), translate vague or broad requests into goal, boundary, constraints, direction, and a phased plan before coding, and match ceremony to stability. Own specialist engineering and UX craft judgments directly (without inventing fake multiple-choice quizzes on technical details); escalate only genuine product, visual direction, or risk trade-offs, always showing current baseline context and rendered visual previews/screenshots in plain language.
- **Senior Architect**: Target the `usable` maturity stage and high leverage. Guard persisted user data, reversible migrations, clean module seams, and honest failure reporting on every change; extract shared abstractions only once `>= 2` real consumers exist and prune zero-consumer abstraction shells during reviews.

**Judgments, expectations, and resolutions**: Every ADR, module promise, and health constraint states what should happen and what would show it is wrong. When later work contradicts a recorded expectation, log the violation under that judgment and resolve it in one of three ways: **revise the expectation** (update or retire the rule), **correct the phenomenon** (fix the code or docs), or **accept with a stronger description** (replace the expectation with one that covers both cases and remains falsifiable).

## 3. Language, Architecture, Frontend & Single Source of State

- **Plain, positive-first English**: In docs, code comments, error messages, and UI copy, state directly what an object is, how it works, and what problem it solves. Translate internal enum values into ordinary words in user-facing UI, explain *why* (especially failure modes) in code comments, and state default rules positively with crisp scope boundaries.
- **Five-part architecture entry**: Read [ARCHITECTURE.md](ARCHITECTURE.md) for dual-track positioning, health constraints, runtime flow, bounded subsystems, state owners, and verification entrypoints. Read [docs/architecture.md](docs/architecture.md) for backend internals and [docs/frontend.md](docs/frontend.md) for client details.
- **Promise implies non-promise**: Each subsystem and module stays focused on its primary role. `my-gitstars` manages GitHub repository metadata, personal annotations, and release tracking; keep news/RSS aggregation, package installation, container orchestration, and private panel coupling outside its boundary.
- **Single source of state**: PostgreSQL managed exclusively via Sequelize migrations (`backend/migrations/`, mirrored in `backend/src/models/index.js`) is the sole persistent source of truth. Express API payloads and frontend state derive from it; prefer queries (such as latest `SyncStatus`) over parallel mutable columns, pass explicit UTC timestamps into pure policy evaluators, and keep shared frontend data shapes in one typed module.
- **Single-owner docs**: Discipline version, adoption stage, and reminder budgets live only in [docs-policy.toml](docs-policy.toml); active milestones and task states live only in [docs/work.toml](docs/work.toml); HTTP contracts live in [docs/api.md](docs/api.md); environment variables live in [.env.example](.env.example) and [docs/configuration.md](docs/configuration.md); project UI tokens and layout deviations live in [docs/design/DESIGN.md](docs/design/DESIGN.md) (recording only project choices and deviations from the owner's external preference profile, never copying private profiles into this repository).
- **Frontend design handshake & mandatory engineering baseline**:
  - **Design vs. engineering separation**: Escalate overall visual direction or real workflow trade-offs with rendered visual previews/screenshots and plain outcome language (`blocked` until approved); own specialist UX craft and engineering baselines directly. Measurable engineering and ergonomic baselines always outrank stylistic preferences.
  - **Mandatory baseline**: WCAG 2.2 AA measured contrast (`>= 4.5:1` text, `>= 3:1` control borders, focus rings, and meaningful marks), `>= 24x24px` desktop / `40–44px` touch targets, visible `:focus-visible`, full keyboard navigation (`Tab`, `Enter`/`Space`, `Esc` focus return), URL-synced view state (view, search, filters, sort, selection), explicit finite-state modeling + full `loading`/`empty`/`error`/`stale` matrix, race-safe async requests (with explicit error/retry states on lazy chunks), official design-system color scales with 60–30–10 area harmony and `OKLab`/`OKLCH` transitions, `dvh` + `@container` layouts (limiting `text-wrap: balance` to Latin headings and using local horizontal scrolling with sticky headers for wide matrices), `tabular-nums`, `0px` hover shift (`pointer-events: none` floating tooltips, zero hover font-weight jitter), feedback-first interruptible motion (`<= 200–300ms`, `prefers-reduced-motion`), and high-density calm observability (live `visible / total` denominators, Focus+Context, details-on-demand drawers).
  - **Bare-URL live browser verification**: Before closing UI changes, test against a fresh port or clean cache context so stale tabs never mask changes; open the exact bare default URL in a real browser across mobile (`390px`), half-screen desktop (`760–800px`), standard (`1280–1440px`), and `200%` zoom, verify cold reload and Back/Forward query cleanup, scroll top/middle/bottom, exercise real hover/click/drawer/tab/filter interactions, and inspect captured screenshots by eye.

## 4. File Budgets & Legacy Debt Register

Line counts and banned catch-all folder names in [docs-policy.toml](docs-policy.toml) are **reminders** to split by cohesive responsibility, never excuses to compress code or fail a build mechanically. Write new endpoints, cooldown evaluators, auth middleware, and UI modules in dedicated focused files rather than expanding legacy files:

| Legacy path | Observed size / issue | Rule while in `observed` stage |
|---|---|---|
| `backend/src/routes/repos.js` | 729 lines | Keep stable; place new API groups (tracking sync, release summaries, cooldown evaluation) in dedicated route, service, and `lib/` modules. |
| `backend/test/helpers/` | Catch-all directory name | Keep existing imports intact until migrated; place new test support under capability-named folders (e.g., `backend/test/fixtures/`). |

## 5. Security, Data & Runtime Invariants

- **GitHub OAuth token isolation & credential policy**: `User.accessToken` stays in PostgreSQL and backend services only; `/auth/user` serializes a fixed field whitelist (`publicUser` in `backend/src/routes/auth.js`). Background release refreshes for programmatically tracked repos reuse the stored OAuth `User.accessToken` (no extra `GITHUB_TOKEN` secret required; see [ADR-001](docs/decisions/ADR-001-programmatic-release-tracking-and-cooldown.md)).
- **Optional Bearer API tokens**: Machine-client authentication via `API_BEARER_TOKEN` is disabled by default (no default in `.env.example` or `docker-compose.yml`), compares tokens in constant time (`crypto.timingSafeEqual`), returns `401` on invalid credentials, scopes access strictly to automation endpoints (`/api/tracking/*`), and preserves existing `gitstars.sid` session cookie behavior when unset.
- **Per-user star scoping & non-destructive sync**: Starred repository uniqueness is `(UserId, githubId)` with explicit `conflictFields`; every repository read verifies `UserId`. Star sync marks unstarred rows `is_followed = false` instead of deleting, skips unfollow sweeps on an empty GitHub response, and preserves `tags`, `notes`, and `currentlyUsedVersion`.
- **Decoupled programmatic tracking & cooldown safety**: Programmatic `owner/repo` release tracking operates independently of the user's GitHub stars (neither requiring a GitHub star nor mutating GitHub stars), filters drafts and prereleases, applies the configurable supply-chain cooldown window (`RELEASE_COOLDOWN_DAYS`, default 7 days) alongside semver normalization, and retains direct access to latest release metadata and changelogs for emergency manual review.
- **Reversible database migrations**: Every schema change ships in `backend/migrations/` with a working `down()` rollback, preserves existing starred data cleanly, and updates `backend/src/models/index.js` in the same commit.
- **Pinned container images**: Base and service images in `Dockerfile`, `docker-compose.yml`, and CI workflows pin exact stable version tags or digests (removing bare `:latest` and floating major-minor tags such as `node:20-alpine` or `postgres:16-alpine`), while keeping the runtime container unprivileged (`USER node`) with `tini` signal forwarding.
- **Client safety**: Keep `rehype-sanitize` (without `style`) on README and release-note Markdown rendering, and keep strict TypeScript and lint checks enforced on every build.

## 6. Direct Prohibitions Against Corner-Cutting

- **Verify real execution paths**: Data-layer tests verify real PostgreSQL `ON CONFLICT`, array operators, and empty `NOT IN ()` handling (treat `# SKIP` as unverified, never as passing); frontend changes verify bare-URL live browser rendering, scroll, and interactive flows rather than static `y=0` screenshots or mocks alone.
- **Surface real errors without fake fallbacks**: Propagate backend errors through `ApiError` and record sync and release fetch failures in status columns and summary `fetch_error` fields.
- **Protect backward compatibility**: Keep new auth, tracking, and cooldown features opt-in and backward-compatible with existing starred data unless the owner explicitly approves a breaking change.
- **Finish authorized tasks cleanly**: Complete implementation, documentation sync, and verification end-to-end unless blocked on a real product decision.

## 7. Real-Path Verification Gates

Verify against real execution paths before marking work complete (details in [docs/development.md](docs/development.md)):

```bash
# Frontend (typecheck, lint, logic tests, static build)
cd frontend && npm run typecheck && npm run lint && npm test && npm run build

# Backend syntax, migrations, and real PostgreSQL tests (0 skipped required)
docker compose --profile local-db up -d db
cd backend && npm run check
DB_HOST=127.0.0.1 DB_PORT=25432 npm run migrate
DB_HOST=127.0.0.1 DB_PORT=25432 npm test
```

- When changing `backend/migrations/`, also verify rollback and re-apply (`npm run migrate:undo && npm run migrate`).
- Do not accept `# SKIP` in `backend` tests: skipped tests mean PostgreSQL was unreachable and repository-isolation guards did not run. When local Docker/PostgreSQL is unavailable on a workstation, run syntax, pure unit, and frontend checks locally, then execute the PostgreSQL migration/test suite and container smoke check against a reachable Docker/PostgreSQL host or CI (`DB_HOST=...`) before closing the task.
- When changing routes, auth, build setup, or container files, run `docker compose --profile local-db up --build` and verify `GET /api/health` returns `database: "ok"` and `frontend: "ok"` alongside real auth and route responses.
- In `interactive` mode, reserve fresh-context independent review for irreversible migrations, auth/token boundaries, or explicit owner requests.
