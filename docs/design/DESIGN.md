---
doc_type: design-system
status: current
authority: normative
---

# `my-gitstars` — Design System & Interaction Model

This file defines the visual language, preserved layout invariants, semantic tokens, and frontend engineering contract for the Vite + React + TypeScript + Tailwind + minimal Radix SPA (`M-FE-01`).

## 1. Approval Status, Audience & Product Invariants

- **Approval status & source**: `approved` — Owner approved the shortest-column waterfall Masonry `Cards` view and requested higher tonal contrast with clear visual hierarchy, a right-side fan-out detail drawer replacing centered popups, and an Astral-style 3-column master-detail `Compact` view.
- **Primary users & usage cadence**: Self-hosting engineers organizing hundreds to thousands of GitHub stars (recalling what repositories do, tagging in bulk, searching private notes, reading READMEs) and checking open-source release readiness across the 7-day supply-chain cooldown window.
- **Target devices & environment**: Desktop pointer + keyboard primary (`760px` half-screen splits through `1920px+` ultrawide monitors), remaining operable down to `360–390px` mobile and `200%` browser zoom. Light-first daylight craft with full dark-mode parity.
- **Core layout & workflow invariants**:
  1. **Dual-view workspace (`Cards` Masonry waterfall + `Compact` Astral 3-column master-detail)**:
     - **`Cards` view (default)**: Every pixel to the right of the `256px` filter sidebar belongs to a responsive multi-column **shortest-column Masonry waterfall** (computed from canvas width via `ResizeObserver` with `minColWidth = 316px`, `gap = 14px` — 3 columns at `1440px`, 2 at `780px`, 4–5 on ultrawide monitors). Cards flow into independent flex columns using greedy shortest-column placement so items `#1, #2, #3` stay across the top and shorter cards pack tightly beside tall outliers. Clicking `Details` (or any release status/version pill) fans out a **right-side detail drawer** (`min(760px, 58vw)`) with `0px` Masonry column reflow and `Esc` focus return.
     - **`Compact` view (Astral 3-column layout on `>= 860px`)**: Uses the full viewport width efficiently via three coordinated panes — `[256px Filter Sidebar]` | `[320–430px Scrollable Compact Repo List]` | `[flex-1 Docked Right Detail Pane]` — eliminating sparse full-width tables and blocking modal popups. Clicking any row (or stepping with `↑`/`↓` or `j`/`k`) updates the docked right pane immediately while keeping list context visible. Below `860px`, the compact list spans full width and opens the same right-side fan-out drawer on selection.
  2. **Self-contained, scannable repository cards with outlier guards**: Normal descriptions render completely untruncated (up to 6 lines; abnormally long outlier descriptions soft-clamp past 6 lines with an inline `Show more` / `Show less` toggle). Each card displays bold `owner/name` hierarchy (with `overflow-wrap: anywhere`), starred date, clickable cooldown-aware update status pills, high-contrast **custom tags** (Radix `blue-4` fill + `blue-12` ink, up to 8 inline with active matches promoted first, inline `×` remove, plus `+N` expand) alongside **GitHub topics** (neutral `slate-3` pills, up to 4 inline + `+N` expand), an inline `+` tag editor with frequency-sorted autocomplete, and a recessed single-row footer (stars, forks, clickable version/cooldown pill, GitHub language dot + name, `Details`).
  3. **Filtered-result-set bulk tagging in the main toolbar**: Keep the `Tag N shown...` + `Add to all` / `Remove` workflow directly in the main toolbar so users can narrow down dozens or hundreds of repositories with filters/boolean expressions and tag the entire result set in one confirmed transaction.
  4. **Left `256px` faceted filter sidebar**: Grounded on Radix `slate-3` (`#F0F0F3`) to separate navigation chrome from white cards and reader surfaces. Preserves stacked boolean expressions (`(react OR vue) AND NOT deprecated`), tag search, `Manage custom tags` (searchable Radix `Dialog`), and dynamic faceted counts across `Custom tags`, `Languages` (with GitHub language dots), and `Topics`.
  5. **High-tag-count & in-place expansion safeguards**: Pin the boolean query and `Search tags...` controls at the top of the sidebar, pin selected tags to the top of each category, keep each category collapsible (top 10 by default, `Topics` collapsed until searched or expanded), and expand card overflow strictly in place within its masonry column.

## 2. Spatial Structure & URL / State Contract

- **Shell (`100dvh` flex column)**:
  - **Header (`auto` height, single row on `>= 1024px`)**: Crisp white surface anchored by `--border-strong` (`slate-8`) and subtle elevation shadow; brand mark + solid-accent `Stars | Release Tracking` capsule switcher, compact Sync pill + last-synced timestamp (with a `2px` bottom progress bar only while syncing; polling stops when idle), inline `tabular-nums` stats (`Starred`, `Upgrade ready`, `Cooldown`, `Untagged`, `Unstarred`), and right utility icons (Export JSON, Import JSON, Prune unstarred, Theme toggle, User chip, Logout) all carrying explicit `aria-label`s.
  - **Body (`flex-1 min-h-0 flex`)**:
    - Left `256px` faceted filter sidebar (`#F0F0F3` light / `#18191B` dark; collapsible slide-over sheet below `1024px`).
    - Right workspace (`flex-1 min-w-0 flex flex-col`):
      - Sticky frosted toolbar (`slate-2` frost + `slate-8` bottom border): Search input (`/` or `Cmd/Ctrl+K`), Sort dropdown, `Tag N shown...` + `Add to all` / `Remove`, quick-filter capsule row with solid active state, accurate live denominator (`Showing X of Y starred`), and high-contrast `Cards | Compact` segmented toggle.
      - **`Cards` mode**: Independently scrolling shortest-column Masonry waterfall over the single in-memory dataset fetched once on load + on-demand right-side fan-out `RepoDetailDrawer`.
      - **`Compact` mode**: Astral 3-column master-detail split (`CompactSplitView`) on `>= 860px` pairing the scrollable compact repo list (`320–430px`) with the docked `RepoDetailPane` (`flex-1`); collapses cleanly to a single-column compact list + right fan-out drawer below `860px`.
  - **Shared Repository Detail Pane (`RepoDetailPane`)**: Used identically in both the right fan-out drawer and the docked Compact right pane. Displays `owner/repo` external link, Prev/Next repo stepper, Stars/Forks/Language/Running version metadata bar, editable tags with autocomplete, and three tabs (`README`, `Releases & Cooldown` with semantic dot, `Notes` with saved-note dot). Defaults to `README` on `Stars` and `Releases & Cooldown` on `Release Tracking`.
  - **Sign-in View (`/` — `transient` posture)**: Single centered white platter on the grounded `slate-5` canvas with logo, one plain summary sentence, OAuth error alert when present, and one primary `Continue with GitHub` button.
- **URL state & finite-state modeling**:
  - Sync `tab`, `q`, `quick`, `tags`, `expr`, `sort`, `view`, `repo`, and `panel` to URL query parameters (`replaceState` while typing/filtering/stepping in Compact split, `pushState` for tab or drawer opens) so refresh, shared links, and Back/Forward preserve exact context.
  - Use explicit race-safe request sequencing across README and release fetches and explicit error/loading/empty states everywhere.

## 3. Typography & Semantic Tokens (Verified WCAG 2.2 AA / AAA)

- **Typography**:
  - Sans UI & prose: `Geist, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", system-ui, sans-serif` (`W3C clreq` CJK-Latin balance, `text-wrap: pretty` on descriptions).
  - Monospace (versions, boolean queries, Markdown notes, code): `Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace`.
  - Apply `font-variant-numeric: tabular-nums` to all counters, star/fork metrics, dates, and tag counts.
  - Strong focal hierarchy: repository names render at `15px` (`Cards`) / `14px` (`Compact`) weight `700` in `#1C2024`, separated cleanly from `owner/` (`12–13px`, weight `500`, `slate-11`).
- **4-Plane Surface Ladder & Semantic Tokens** (official **Radix UI Colors v3** + **Apple Blue**, mathematically verified for WCAG 2.2 AA `>= 4.5:1` text and `>= 3.0:1` borders):
  - **Light mode (primary)**:
    - `--bg-canvas`: `#E0E1E6` (Radix `slate-5` + subtle cool `OKLab` edge mist — grounds pure white cards cleanly)
    - `--bg-sidebar`: `#F0F0F3` (Radix `slate-3` — distinct navigation plane)
    - `--bg-list`: `#F9F9FB` (Radix `slate-2` — Astral compact master list plane)
    - `--bg-surface`: `#FFFFFF` (cards, header, docked/drawer detail reader)
    - `--bg-subtle`: `#F0F0F3` (Radix `slate-3` — recessed card footers, version tiles, topic pills, code blocks)
    - `--bg-hover`: `#E8E8EC` (Radix `slate-4`)
    - `--bg-selected`: `#E6F4FE` (Radix `blue-3` + `3px` left `#0071E3` indicator bar)
    - `--ink-primary`: `#1C2024` (Radix `slate-12` — `16.39:1` on surface, `14.41:1` on sidebar)
    - `--ink-secondary`: `color-mix(in oklab, #1C2024 78%, #60646C)` (~`11:1` prose legibility)
    - `--ink-muted`: `#60646C` (Radix `slate-11` — `5.94:1` on surface, `5.22:1` on sidebar)
    - `--hairline`: `#CDCED6` (Radix `slate-7`), `--border-strong`: `#B9BBC6` (Radix `slate-8`), `--control-border`: `#80838D` (Radix `slate-10` — `3.78:1` on surface, `3.33:1` on sidebar)
    - `--accent`: `#0066CC` (`5.57:1` on surface, `4.89:1` on sidebar) / primary fill `#0071E3` (`4.70:1` with `#FFFFFF`) / custom tag fill `#D5EFFF` (`blue-4`) + `#113264` (`blue-12`, **`10.59:1` AAA**) + `#8EC8F6` (`blue-7`) border
    - `--status-ready`: `#193B2D` (`grass-12`) on `#DDF3E4` (`grass-4`, **`10.57:1` AAA**) with `#65BA74` (`grass-8`) border and `#46A758` (`grass-9`) dot
    - `--status-cooldown`: `#4F3422` (`amber-12`) on `#FFF7C2` (`amber-3`, **`10.47:1` AAA**) with `#E2A336` (`amber-8`) border and `#AB6400` (`amber-11`) dot
    - `--status-risk`: `#641723` (`red-12`) on `#FFDBDC` (`red-4`, **`9.72:1` AAA**) with `#EB8E90` (`red-8`) border and `#E5484D` (`red-9`) dot
  - **Dark mode (supported, official Radix Dark v3)**:
    - `--bg-canvas`: `#111113` (`slateDark-1`), `--bg-sidebar`/`--bg-list`: `#18191B` (`slateDark-2`), `--bg-surface`: `#212225` (`slateDark-3`), `--bg-subtle`: `#272A2D` (`slateDark-4`), `--ink-primary`: `#EDEEF0` (`13.70:1`), `--ink-muted`: `#B0B4BA` (`7.64:1`), `--control-border`: `#777B84` (`3.75:1`), semantic dark badges using Radix Dark step-4 fills + step-8 borders + step-11 ink (`5.84:1`–`9.13:1`).
- **Geometry & targets**:
  - `--radius-card: 12px`, `--radius-modal: 14px`, `--radius-pill: 9999px`.
  - Interactive targets `>= 24x24px` on desktop (`>= 40x40px` on touch).

## 4. Primitives, Engineering Baseline & Motion

- **Minimal Radix UI primitives only**: `Dialog`, `AlertDialog`, `Tabs` — keeping `npm ci` clean with zero `--legacy-peer-deps`.
- **Safe confirmation dialogs**: All destructive or bulk actions use Radix `Dialog` / `AlertDialog` showing exact affected counts.
- **Zero shift & feedback-first motion**: `scrollbar-gutter: stable`, `0px` hover layout shift, `160–185ms cubic-bezier(0.22, 1, 0.36, 1)` transitions on compositor properties (including right-side drawer fan-out), `prefers-reduced-motion` honored, and IME-safe `Cmd/Ctrl + Enter` saving in Notes.
