---
id: ADR-001
kind: decision
status: current
title: "Programmatic non-starred release tracking, OAuth token reuse, supply-chain cooldown policy, Bearer API auth, and shared v1 summary envelope"
sources: []
affects: []
supersedes: []
---

# ADR-001: Programmatic Release Tracking, Supply-Chain Cooldown & v1 Summary Contract

## Context & Problem

`my-gitstars` currently tracks releases only for repositories a user has starred on GitHub and tagged with `VERSION_TRACKING_TAG` (`version-tracking`), authenticated exclusively through a browser session cookie (`gitstars.sid`). Release comparison in `backend/src/services/releaseService.js` performs raw string equality (`currentVersion !== latestVersion`) against the newest release immediately upon publication.

Expanding `my-gitstars` into an authoritative open-source release tracker for downstream automation (software inventory scripts, fleet version dashboards, webhook/n8n alerts, and AI agents) introduces four requirements that the existing star-only design cannot satisfy cleanly:

1. **Non-starred programmatic tracking**: Automation needs to register normalized lowercase `owner/repo` entries and running versions idempotently without requiring GitHub stars or mutating the user's star list.
2. **Supply-chain cooldown and semver accuracy**: Recommending a release minutes after publication exposes downstream systems to compromised releases. Raw string comparison also flags false updates on `v1.2.0` vs `1.2.0` and misses tag-named prereleases when maintainers leave GitHub's `prerelease` boolean unset.
3. **Machine authentication and GitHub API credential reuse**: Automation clients need optional Bearer token auth (`API_BEARER_TOKEN`), while background release refreshes need a reliable GitHub API credential path without adding unnecessary token rotation overhead.
4. **Stable machine-readable contract**: Downstream consumers need one read-only v1 JSON envelope (`GET /api/tracking/releases/summary`) carrying both `latest` and cooldown-matured `safe` release windows plus explicit status and error visibility.

## Decisions & Trade-Offs

### 1. Data Model: Dedicated `TrackedRepos` + `TrackedReleases` Tables

- **Chosen approach**: Add two dedicated tables via reversible Sequelize migration (with matching models in `backend/src/models/index.js`):
  - **`TrackedRepos`**: Keyed by unique normalized lowercase `repo` (`owner/repo`, validated `^[a-z0-9_.-]+/[a-z0-9_.-]+$`), storing `owner`, `name`, `currentlyUsedVersion` (nullable free string, including moving tags like `latest` or versions older than the newest 30 releases), `source` (optional origin label), `notes` (optional), `hasReleases`, `releasesLastFetched`, `releasesFetchError`, and timestamps.
  - **`TrackedReleases`**: Keyed by unique `(trackedRepoId, githubReleaseId)`, storing `tagName`, `name`, `body`, `htmlUrl`, `publishedAt`, `isPrerelease`, `isDraft`.
  - **Idempotent sync (`POST /api/tracking/repos/sync`)**: Accepts an array of `{ repo, currently_used_version, source?, notes? }`, normalizes `repo` to lowercase `owner/repo`, upserts rows without blocking on live GitHub API calls, and leaves existing `Repos` rows untouched. An optional `mode` (`upsert` default vs `replace` for full-inventory reconciliation) controls whether omitted entries remain tracked.
  - **6-hour scheduler integration**: `schedulerService.js` runs a dedicated tracking tick (sharing the 6-hour interval, 50-repo per-tick cap, 1-second pacing, `< 50` rate-limit stop, and 30-minute error backoff) that refreshes `TrackedRepos` oldest-fetched first. Unlike `githubService.getRepositoryReleases()`'s silent `404 -> []` shortcut, tracking refresh distinguishes a missing/inaccessible repository (`404` on repo lookup -> recorded in `releasesFetchError`) from a valid repository with zero releases.
- **Relationship to starred `version-tracking` repos**: Existing starred repositories in `Repos` remain untouched and backward-compatible. `TrackedRepos` serves as the authoritative registry for `/api/tracking/*`; when a repository exists in both `Repos` and `TrackedRepos`, a scheduler cycle can reuse the same release fetch result to save GitHub API quota while keeping user star data isolated.
- **Rejected alternative — Extending `Repos` with `isTracked` flags**:
  - `Repos` enforces `UNIQUE (UserId, githubId)` and couples directly to `SyncService.reconcileUnfollowed()`, `DELETE /api/repos/unfollowed`, `GET /api/stats`, `GET /api/repos`, and frontend star filtering. Storing non-starred rows inside `Repos` would risk star-sync regressions and force live GitHub lookups during `POST /api/tracking/repos/sync` just to obtain `githubId`.

### 2. Optional Bearer Token Auth & GitHub API Credential Ownership

#### 2.1 Automation Route Authentication
- Add optional `API_BEARER_TOKEN` (disabled by default; unset in `.env.example` and passed through as a bare variable name in `docker-compose.yml`).
- Dedicated middleware (`backend/src/middleware/trackingAuth.js`) authorizes `/api/tracking/*`:
  - Accepts either a valid `Authorization: Bearer <token>` header (when `API_BEARER_TOKEN` is configured, compared in constant time via `crypto.timingSafeEqual` after length/hash normalization) or an authenticated `gitstars.sid` browser session.
  - Rejects invalid or missing credentials with `401 {"error": "Unauthorized"}`.
  - Scopes Bearer tokens strictly to `/api/tracking/*`—never to `/auth/*`, `/api/sync`, `/api/repos/*`, `/api/export`, or destructive star routes.
  - When `API_BEARER_TOKEN` is unset, existing session cookie auth works identically and Bearer headers return `401`.

#### 2.2 GitHub API Credential Resolution for Background Refresh (Settled: Reuse Stored OAuth Token)
- **Chosen approach (Owner confirmed Option B2)**: Keep the existing GitHub OAuth credential model unchanged—do **not** introduce a separate `GITHUB_TOKEN` env var or bypass OAuth startup validation.
  - When refreshing `TrackedRepos` on the 6-hour schedule or on demand via Bearer token, resolve the GitHub API token from the stored OAuth `User.accessToken` in PostgreSQL (the single signed-in user by default; in a multi-user install, optional `TRACKING_GITHUB_USER` selects the GitHub username whose token is used).
  - If no signed-in user with a non-null `accessToken` exists yet, record a clear actionable error in `releasesFetchError` and top-level summary `error` (`Sign in once via GitHub OAuth to enable release refreshes`) rather than silently falling back to unauthenticated 60 req/hr calls.
- **Rejected alternatives**:
  - *Dedicated `GITHUB_TOKEN` (layered or mandatory)*: Adds a second GitHub token to issue and rotate even though single-user self-hosted deployments already maintain a valid OAuth token through normal browser login. Revisit only if headless-only deployments without OAuth become a primary use case.

### 3. Supply-Chain Cooldown Policy & 5-State Semver Evaluation

#### 3.1 Pure Policy Evaluator (`backend/src/lib/releasePolicy.js`)
Place version parsing, prerelease detection, cooldown math, and status classification in a pure, clock-injectable module (`nowUtc` passed explicitly) with zero database or network coupling:

- **Stable release filtering**: Exclude releases where `isDraft === true`, `isPrerelease === true`, or `tagName` matches common prerelease markers (`-(alpha|beta|rc|dev|pre|preview|canary|next|snapshot)` or `nightly` / `edge`, case-insensitive).
- **Semver normalization**: Strip a leading `v`/`V` before numeric version comparison so `v1.2.0` and `1.2.0` compare equal. Parse standard 2- and 3-segment numeric versions (`major.minor[.patch]`) deterministically; tags that cannot be parsed cleanly yield `unknown` instead of guessing.
- **Two stable windows**:
  - `latest`: Newest stable release (`tag`, `version`, `published_at`, `age_days`, `url`).
  - `safe`: Newest stable release with `age_days >= cooldown_days`, where `cooldown_days` defaults to `RELEASE_COOLDOWN_DAYS` (`7`) and can be overridden per request (`?cooldown_days=N`, `0` disables cooldown).
- **Deterministic 5-state `upgrade_status`** (evaluated in order):
  1. `latest_tag_risk`: `currently_used_version` is an unpinned moving tag (`latest`, `:latest`, `main`, `master`, `edge`, `nightly`, `stable`, case-insensitive). `update_available: false`.
  2. `unknown`: No stable release has been fetched yet, OR `currently_used_version` is absent/unparseable as a comparable version. (`latest` and `safe` are still populated whenever fetched, enabling multi-host consumers to compare local versions.) `update_available: false`.
  3. `upgrade_available`: `safe` exists and `semver(safe) > semver(current)`. `update_available: true`.
  4. `cooldown`: No `safe > current`, but `latest` exists and `semver(latest) > semver(current)` (release age `< cooldown_days`). `update_available: false`.
  5. `up_to_date`: `semver(current) >= semver(latest)` (and `>= semver(safe)`). `update_available: false`.

#### 3.2 Emergency Manual Review Path
Even when `upgrade_status === "cooldown"`, the summary item still returns full `latest` metadata (`tag`, `version`, `published_at`, `age_days`, `url`) and `my-gitstars` retains the cached release notes so an operator responding to a critical CVE can inspect the changelog and upgrade early by choice.

#### 3.3 Web UI Integration
Keep the legacy Next.js `new_frontend/` frozen without throwaway patches (`Repos.updateAvailable` stays backward-compatible while gaining normalized semver comparison internally). Surface the full 7-day cooldown indicators (`Ready to upgrade`, `Waiting X/7d`, `Unpinned tag`) natively inside the new Vite + React + Tailwind + Radix frontend planned in `M-FE-01` ([docs/design/DESIGN.md](../design/DESIGN.md)).

### 4. Shared v1 Read-Only JSON Envelope (`GET /api/tracking/releases/summary`)

- **Query parameters**:
  - `updates_only=true`: Return only actionable items (`upgrade_available` and `latest_tag_risk`; also includes `cooldown` when combined with `include_cooldown=true`).
  - `cooldown_days=<int >= 0>`: Override `RELEASE_COOLDOWN_DAYS` (default `7`; `0` returns immediate comparison).
  - `include_cooldown=true`: Include `cooldown` items alongside `updates_only=true` filtering.
  - `repo=<owner/repo[,owner/repo]>`: Filter to one or more normalized repositories for targeted multi-host dashboards.
- **Response shape**:
  ```json
  {
    "schema_version": 1,
    "domain": "opensource_releases",
    "owner": "my-gitstars",
    "host_id": "fleet",
    "generated_at": "2026-12-01T00:00:00.000Z",
    "stale_after_seconds": 28800,
    "status": "ok",
    "error": null,
    "summary": {
      "total": 1,
      "upgrade_available": 1,
      "cooldown": 0,
      "up_to_date": 0,
      "latest_tag_risk": 0,
      "unknown": 0,
      "fetch_errors": 0
    },
    "delta": { "added": [], "changed": [], "removed": [] },
    "items": [
      {
        "repo": "owner/repo",
        "currently_used_version": "1.2.0",
        "upgrade_status": "upgrade_available",
        "update_available": true,
        "cooldown_days": 7,
        "latest_version": "1.4.0",
        "safe_version": "1.3.0",
        "latest": {
          "tag": "v1.4.0",
          "version": "1.4.0",
          "published_at": "2026-11-30T00:00:00.000Z",
          "age_days": 1.0,
          "url": "https://github.com/owner/repo/releases/tag/v1.4.0"
        },
        "safe": {
          "tag": "v1.3.0",
          "version": "1.3.0",
          "published_at": "2026-11-15T00:00:00.000Z",
          "age_days": 16.0,
          "url": "https://github.com/owner/repo/releases/tag/v1.3.0"
        },
        "release_url": "https://github.com/owner/repo/releases/tag/v1.3.0",
        "published_at": "2026-11-15T00:00:00.000Z",
        "checked_at": "2026-12-01T00:00:00.000Z",
        "fetch_error": null
      }
    ]
  }
  ```
- **Envelope `status` derivation**:
  - `failed`: Database error, no usable GitHub OAuth token stored, or every tracked repository failed to fetch with zero cached releases.
  - `stale`: Tracked repositories exist and the newest successful check is older than `stale_after_seconds` (`28800` = 8 h, matching the 6 h tick plus a 2 h buffer).
  - `partial`: Some tracked repositories have `fetch_error` or have not completed an initial fetch, while others are fresh.
  - `ok`: All tracked repositories are fresh within `stale_after_seconds` (or the tracking list is empty).
- **`delta` semantics on read-only `GET`**: `GET /api/tracking/releases/summary` stays strictly side-effect-free and returns `{ "added": [], "changed": [], "removed": [] }` by default.
- **Clean downstream payloads**: Keep the envelope strictly to domain fields (`upgrade_status`, `latest`, `safe`, `fetch_error`) with no narrative caveat arrays or redundant hash fields that bloat downstream automation and AI agent context.

## Expectation & Falsification Conditions

- **Expectation**:
  1. Automation clients can sync an inventory of `owner/repo` + `currently_used_version` entries and consume `GET /api/tracking/releases/summary` via optional `API_BEARER_TOKEN` while reusing the stored GitHub OAuth token, without touching GitHub stars, breaking existing `Repos` data, or recommending upgrades inside the 7-day cooldown window.
  2. All new tracking, auth, and cooldown modules stay within the 500-line reminder budget, pass real PostgreSQL tests with 0 skips and clean `migrate:undo && migrate`, and leave `backend/src/routes/repos.js` untouched.
  3. Downstream dashboards, webhook workflows, and AI agents consume the v1 summary envelope directly without custom version-parsing workarounds.
- **Wrong if**:
  - Star sync or `DELETE /api/repos/unfollowed` alters or deletes programmatically tracked rows (or vice versa).
  - Reusing the OAuth token fails regularly in practice due to token expiration or headless-only setups, requiring an optional `GITHUB_TOKEN` fallback later.
  - Real-world upstream tag formats (such as CalVer `2026.11.0`, `v`-less tags, or monorepo prefixes) cause a high rate of `unknown` states that force downstream consumers to re-implement version parsing.
  - Cooldown suppression hides critical security updates because `latest` metadata or changelog links are omitted or unreachable.

*(Record any future expectation violations and their resolution—revise the expectation, correct the phenomenon, or accept with a stronger description—below this line.)*
