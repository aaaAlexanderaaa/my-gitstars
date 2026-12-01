---
doc_type: guide
status: current
authority: guidance
---

# Engineering Discipline Adoption Record

`my-gitstars` adopted the `template-project` engineering discipline baseline on **2026-11-24** (starting at repo commit `1f405f7`) and synced its discipline rules on **2026-11-30**. The authoritative `discipline_version`, upstream `template_commit`, maturity stage (`usable`), collaboration mode (`interactive`), adoption stage (`observed`), source roots, reminder budgets, and severity settings live only in [docs-policy.toml](../docs-policy.toml).

## 1. Repository Inventory at Adoption

Measured against commit `1f405f7` (clean working tree, Path B onboarding for an existing codebase; re-inventoried on 2026-11-30 via `read_rules.py onboard`):

- **Codebase size**: 12,168 lines across 151 code/style files (web UI and CSS present).
- **Stack**: Express + Sequelize + PostgreSQL backend (`backend/src/`), static SPA frontend (currently Next.js 14 static export under `new_frontend/`, approved for Vite + React + Tailwind + minimal Radix migration in `T-031`), single-container Docker deployment.
- **Current adoption stage**: `observed` — structural gaps and legacy file-size debt report as non-blocking advisories while existing CI and business behavior stay intact.
- **Helper scripts**: `template-project` Python checker scripts are not vendored into this Node.js/TypeScript repository; `check_docs.py --root <repo>` runs externally against this repository root when syncing or auditing.

## 2. Synchronization Matrix Against `template-project`

| Discipline area | Status | Concrete repository facts and local owner |
|---|---|---|
| **Goal-anchored priority order & three-perspective judgment** | Adopted and synced | Written into [AGENTS.md](../AGENTS.md) for the `usable` maturity stage and `interactive` mode; specialist craft is executed directly while real product/visual trade-offs escalate with baseline context and visual previews. |
| **Judgments, expectations & three resolutions** | Adopted and synced | Codified in [AGENTS.md](../AGENTS.md) and applied in [ADR-001](decisions/ADR-001-programmatic-release-tracking-and-cooldown.md): decisions state falsifiable expectations, and observed violations resolve by revising the expectation, fixing the phenomenon, or accepting with a stronger description. |
| **Plain, positive-first English & information organization** | Adopted and synced | Existing [README.md](../README.md) and `docs/*.md` organize by reader task; positive-first prose rules and clean downstream payload expectations are codified in [AGENTS.md](../AGENTS.md). |
| **Five-part architecture, health constraints & single source of state** | Adopted and synced | [ARCHITECTURE.md](../ARCHITECTURE.md) covers dual-track scope, health constraints, Mermaid runtime flow, bounded subsystems, forbidden couplings, and state owners, linking to [docs/architecture.md](architecture.md) and [docs/api.md](api.md). |
| **ADRs & verbatim sources** | Adopted for tracking design | Settled [ADR-001](decisions/ADR-001-programmatic-release-tracking-and-cooldown.md) for programmatic tracking, OAuth credential reuse, cooldown policy, Bearer auth, and the v1 summary envelope. Create `docs/sources.toml` when verbatim owner quotes need cross-session tracking. |
| **Frontend design handshake & engineering baseline** | Adopted and synced | Added [docs/design/DESIGN.md](design/DESIGN.md) (project choices and deviations only, keeping personal preference profiles external) and [docs/design/workbench.md](design/workbench.md); codified WCAG 2.2 AA contrast, URL state sync, finite-state modeling, official-scale 60-30-10 harmony, `dvh`/`@container`, `0px` hover shift, high-density observability, and bare-URL live browser scroll/interaction screenshot audits in [AGENTS.md](../AGENTS.md). |
| **Module specs (`docs/specs/`) & `# Role:` headers** | Deferred (in `observed` stage) | Deferred until new backend tracking modules and the new Vite frontend land; add module specs and `# Role:` headers on new modules before promoting to `scoped_enforcement`. |
| **Reminder-only file budgets & catch-all directory notices** | Adopted and synced | Configured in [docs-policy.toml](../docs-policy.toml) as `"advisory"` reminders (never build-failing errors); legacy oversized files and `backend/test/helpers/` are registered below. |
| **Real-path verification & CI gates** | Already covered locally + codified | [.github/workflows/docker-image.yml](../.github/workflows/docker-image.yml) runs frontend typecheck/lint/test/build, real PostgreSQL migrations + rollbacks, 0-skip backend tests, HTTP smoke checks, and unprivileged Docker assertions; mirrored in [AGENTS.md](../AGENTS.md). |
| **Single-owner facts** | Adopted and synced | Discipline version, adoption stage, and reminder budgets live only in [docs-policy.toml](../docs-policy.toml); roadmap milestones and task states live only in [docs/work.toml](work.toml). |

## 3. Registered Legacy Debt Baseline

Measured against the reminder budgets in [docs-policy.toml](../docs-policy.toml):

| Path | Observed metric | Classification | Handling rule |
|---|---|---|---|
| `new_frontend/app/dashboard/page.tsx` | 903 lines | Oversized source file | Frozen; replaced by the Vite + React + Tailwind + Radix frontend in `T-031`. |
| `backend/src/routes/repos.js` | 729 lines | Oversized source file | Keep stable; place new API groups (tracking sync, cooldown summary) in dedicated route, service, and `lib/` modules. |
| `new_frontend/components/ui/sidebar.tsx` | 726 lines | Unused generated UI primitive | One of 39 unused shadcn/ui files from initial scaffolding; retired when `new_frontend/` is replaced in `T-031`. |
| `backend/test/helpers/` (`db.js`) | Catch-all directory name | Directory naming debt | Keep existing imports working until migrated; place new test support under capability-named directories (e.g., `backend/test/fixtures/`). |

`new_frontend/app/globals.css` measures 112 lines and sits within the style reminder budget.

## 4. Roadmap Pointer & Advancing Beyond `observed`

All active milestones (`M-AUTO-01`, `M-OPS-01`, `M-FE-01`, `M-MOD-01`) and task states live exclusively in [docs/work.toml](work.toml).

Move `[adoption].stage` from `observed` to `scoped_enforcement` in [docs-policy.toml](../docs-policy.toml) once formal module specs exist under `docs/specs/` for the newly added tracking modules and Vite frontend and `managed_paths` targets those modules without blocking untouched legacy files.
