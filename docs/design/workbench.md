---
doc_type: design-surface
status: current
authority: guidance
---

# Workbench Surface Design (`Stars` Waterfall / Astral Split & `Release Tracking`)

This document specifies the dual-view workbench (`Cards` shortest-column Masonry waterfall + `Compact` Astral 3-column master-detail layout), right-side fan-out detail drawer, outlier card guards, high-tag-scale ergonomics, URL parameters, and verification checklist for `/dashboard/` under [docs/design/DESIGN.md](DESIGN.md).

## 1. Reader Task & Dual-View Workflow

- **First-30-second question**:
  - On **Stars (`Cards` view)**: "Scan visual clusters of repositories by description, tag/topic fingerprint, or boolean query; tag single cards inline or tag the whole filtered result set at once; fan out README/Releases/Notes from the right edge without losing waterfall context."
  - On **Stars (`Compact` view — Astral 3-column split)**: "Move rapidly down a focused repository list (`↑`/`↓` or `j`/`k`) while reading each project's README, release cooldown state, and private notes immediately in the docked right pane without opening or closing modal popups."
  - On **Release Tracking**: "See which tracked open-source tools have cleared the 7-day supply-chain cooldown (`Upgrade ready`), which are still cooling down (`Cooldown X/7d`), and which still use risky unpinned tags (`Unpinned tag`)."
- **Why right-side fan-out + Astral Compact split replaces centered modals**:
  - Centered modals obscured the entire repository list/grid and forced repeated open/close cycles when triaging multiple stars.
  - In `Cards` view, a right-side fan-out drawer (`min(760px, 58vw)`) keeps the Masonry columns intact underneath with `0px` column reflow and lets users step Prev/Next (`←`/`→`) or press `Esc` to return focus cleanly.
  - In `Compact` view (`>= 860px`), docking the exact same `RepoDetailPane` permanently to the right of a `320–430px` master list eliminates the horizontal dead space of wide single-row tables and matches the proven Astral (`astralapp/astral`) 3-column workflow.

## 2. Outlier Card Guards & High-Tag-Scale Ergonomics (100+ Custom Tags, 1,000+ Topics)

1. **Outlier length protection on individual cards**:
   - **Descriptions**: Show 1–6 lines untruncated; clamp abnormal descriptions past 6 lines with an inline `Show more` / `Show less` button right on the card.
   - **Custom tags & GitHub topics**: Display up to **8 custom tags** (`blue-4` fill / `blue-12` ink, active matches promoted first, inline `×` remove) and **4 GitHub topics** (neutral `slate-3` pills); collapse excess behind `+N` chips that expand in place within the card's masonry column.
   - **Long unbroken tokens**: Apply `overflow-wrap: anywhere` on titles and descriptions and `min-width: 0; flex: 1 1 0` on every masonry column.
2. **Sticky sidebar controls**: Keep the boolean expression bar (`(react OR vue) NOT old`), `Search tags...`, and `Manage custom tags` pinned at the top of the `256px` `slate-3` sidebar.
3. **Faceted collapsible groups with Top-10 cap & pinned selections**: `Custom tags` and `Languages` (with GitHub Linguist dots) pin selected items at the top plus top 10 by frequency; `Topics` defaults to collapsed until searched or expanded.
4. **Searchable `Manage custom tags` Dialog**: Single searchable Radix `Dialog` showing exact repo counts, inline rename/merge, and scoped deletion confirmation.
5. **Toolbar result-set bulk tagging preserved**: `Tag N shown...` + `Add to all` / `Remove` sits in the sticky frosted toolbar with frequency-sorted autocomplete and a Radix `AlertDialog` showing the exact affected count.

## 3. Responsive Breakpoints

| Viewport | `Cards` view | `Compact` view | Filter sidebar | Detail panel |
|---|---|---|---|---|
| **Ultrawide (`>= 1680px`)** | 4–5 Masonry columns | 3-column Astral split (`256px` + `430px` + `flex-1`) | Fixed `256px` left sidebar | Docked right (`Compact`) / `760px` right fan-out drawer (`Cards`) |
| **Desktop (`1024–1679px`)** | 3 Masonry columns | 3-column Astral split (`256px` + `320–430px` + `flex-1`) | Fixed `256px` left sidebar | Docked right (`Compact`) / `min(760px, 58vw)` right fan-out drawer (`Cards`) |
| **Half-screen (`860–1023px`)** | 2 Masonry columns | 2-column Astral split (`290–360px` + `flex-1`) | Slide-over sheet via `Filters` | Docked right (`Compact`) / right fan-out drawer (`Cards`) |
| **Narrow tablet (`760–859px`)** | 2 Masonry columns | Full-width compact list | Slide-over sheet via `Filters` | Right fan-out drawer on selection |
| **Mobile (`360–759px`)** | 1 column (`0px` overflow) | Full-width compact list | Slide-over sheet via `Filters` | Full-screen `100vw × 100dvh` right fan-out sheet |

## 4. URL State Contract

| Query param | Meaning | History mode |
|---|---|---|
| `tab` | `stars` (default) or `tracking` | `pushState` |
| `q` | Free-text search across name, description, notes | `replaceState` |
| `quick` | Comma-separated quick filters (`ready`, `cooldown`, `risk`, `untagged`, `archived`, `forks`, `unstarred`) | `replaceState` |
| `tags` | Comma-separated active tags/languages/topics | `replaceState` |
| `expr` | Active boolean filter expressions | `replaceState` |
| `sort` | `starredAt-desc` (default), `pushedAt-desc`, `stargazersCount-desc`, `forksCount-desc`, `name-asc`, `status-asc` | `replaceState` |
| `view` | `cards` (default) or `compact` | `replaceState` |
| `repo` | Selected repository key (`star:<id>` / `tracked:<id>`) or `owner/repo` slug | `pushState` (drawer) / `replaceState` (docked split) |
| `panel` | Active detail tab: `readme` (default on `stars`), `releases` (default on `tracking`), or `notes` | `replaceState` |

## 5. Complete State Matrix & Browser Verification

- **States**: Skeleton placeholders on initial load; stale cards/rows stay interactive while syncing (`2px` header progress line, polling stops when idle); empty states with plain explanation and direct `[Sync]` or `[Clear filters]` action; inline error banner; `401` redirects cleanly to `/`.
- **Pre-delivery browser check**: Verify bare default URL (`/dashboard/` and `/`) in live Chrome across `1440px` (Light & Dark, Cards + Right Drawer + Compact Astral 3-column), `780px` half-screen, `390px` mobile, and `200%` zoom, scrolling and exercising real hover/click/keyboard/drawer/tab/filter interactions and inspecting every screenshot by eye.
