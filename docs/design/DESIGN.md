---
doc_type: design-system
status: current
authority: normative
---

# `my-gitstars` — Design System & Interaction Model

This file defines the visual language, preserved layout invariants, semantic tokens, and frontend engineering contract for migrating `my-gitstars` to a standalone Vite + React + TypeScript + Tailwind + minimal Radix SPA (`M-FE-01`). Interactive reference preview: [docs/design/preview.html](preview.html).

## 1. Approval Status, Audience & Preserved Product Invariants

- **Approval status & source**: `approved` — Owner approved the shortest-column waterfall Masonry preview (`T-031` in [docs/work.toml](../work.toml)) and the standalone Vite + React + Tailwind + minimal Radix frontend rebuild.
- **Primary users & usage cadence**: Self-hosting engineers organizing hundreds to thousands of GitHub stars (recalling what repositories do, tagging in bulk, searching private notes) and checking open-source release readiness across the 7-day supply-chain cooldown window.
- **Target devices & environment**: Desktop pointer + keyboard primary (`760px` half-screen splits through `1920px+` ultrawide monitors), remaining operable down to `360–390px` mobile and `200%` browser zoom. Light-first daylight craft with full dark-mode parity.
- **Non-negotiable layout & workflow invariants inherited from the existing UI** *(verified on the live existing dashboard and refined for variable-height cards)*:
  1. **Full-width shortest-column Masonry waterfall (no permanent right drawer, no CSS Grid row-height voids)**: Every pixel to the right of the `256px` filter sidebar belongs to a responsive multi-column **shortest-column Masonry waterfall** (computed from canvas width via `ResizeObserver` with `minColWidth = 316px`, `gap = 14px` — 3 columns at `1440px`, 2 at `780px`, 4–5 on ultrawide monitors). Instead of equal-height CSS Grid rows (where one tall card stretches or leaves blank space beneath shorter neighbors) or CSS `column-count` (which breaks sort reading order and reshuffles cards on pagination), cards flow into independent flex columns using greedy shortest-column placement so items `#1, #2, #3` stay across the top and shorter cards pack tightly beside tall outliers. Full README, Changelog, and Notes open on demand in a spacious centered Radix `Dialog` (`max-w-6xl`, `90dvh`) only when clicked.
  2. **Self-contained, scannable repository cards with outlier guards**: Normal descriptions render completely untruncated (up to 6 lines; abnormally long outlier descriptions soft-clamp past 6 lines with an inline `Show more` / `Show less` toggle so a pathological 15-line paragraph never hijacks a column while keeping 100% of text accessible in place). Each card displays clickable `owner/name` (with `overflow-wrap: anywhere`), starred date, cooldown-aware update status, **custom tags** (soft Apple Blue pills, up to 8 inline with active matches promoted first, inline `×` remove, plus `+N` expand when needed) alongside **GitHub topics** (neutral slate pills, up to 4 inline + `+N` expand), an inline `+` tag editor with frequency-sorted autocomplete, and a single-row `34px` footer (stars, forks, version/cooldown badge, language, `Details`).
  3. **Filtered-result-set bulk tagging in the main toolbar**: Keep the `Tag N shown...` + `Add to all` / `Remove` workflow directly in the main toolbar so users can narrow down dozens or hundreds of repositories with filters/boolean expressions and tag the entire result set in one confirmed transaction (avoiding tedious manual checkbox selection).
  4. **Left `256px` faceted filter sidebar**: Preserves stacked boolean expressions (`(react OR vue) AND NOT deprecated`), tag search, `Manage custom tags` (upgraded from browser `prompt`/`confirm` to a searchable Radix `Dialog`), and dynamic faceted counts computed from the currently filtered results across `Custom tags`, `Languages`, and `Topics`.
  5. **High-tag-count & in-place expansion safeguards**: For accounts with 100+ custom tags and 1,000+ topics, pin the boolean query and `Search tags...` controls at the top of the sidebar, pin selected tags to the top of each category, keep each category collapsible (top 10 by default, `Topics` collapsed until searched or expanded), and expand card overflow (`Show more`, `+N` tags/topics, inline `+` editor) strictly in place within its masonry column so neighboring columns never jump under the pointer.
- **Project-specific visual upgrades over the existing UI**:
  - Replace stark `#FFFFFF`-on-`#FFFFFF` flat borders (`1.26:1`) with a calm daylight cool-mist outer canvas (`#F0F3F7` + subtle `OKLab` edge mist) lifting crisp `#FFFFFF` cards and sidebar/header surfaces, using official **Radix UI Colors v3** (`slate`, `grass`, `amber`, `red`) + **Apple Blue (`#0071E3` / `#0066CC`)**.
  - Distinguish **custom tags** (soft Apple Blue tint) clearly from **GitHub topics** (quiet neutral slate) so the two layers separate immediately at a glance.
  - Fix card-footer wrapping alignment on wide language labels (`TypeScript`), add `tabular-nums` on every count, raise control/input borders to `>= 3:1` WCAG 2.2 AA contrast, and unify the two product tracks via a compact `Stars | Release Tracking` capsule switcher in the top header plus 7-day cooldown status pills (`Upgrade ready`, `Cooldown 3/7d`, `Unpinned tag`).

## 2. Spatial Structure & URL / State Contract

- **Shell (`100dvh` flex column — replacing brittle `calc(100vh - 73px)`)**:
  - **Header (`auto` height, compact single row on `>= 1024px`)**: Brand mark + `Stars | Release Tracking` capsule switcher, compact Sync pill + last-synced timestamp (with a `2px` bottom progress bar only while syncing; polling stops when idle), inline `tabular-nums` stats (`Starred`, `Upgrade ready`, `Cooldown`, `Untagged`, `Unstarred`), and right utility icons (Export JSON, Import JSON, Prune unstarred, Theme toggle, User avatar, Logout) all carrying explicit `aria-label`s.
  - **Body (`flex-1 min-h-0 flex`)**:
    - Left `256px` faceted filter sidebar (`md` collapsible slide-over sheet below `1024px`) with sticky top search + boolean expression input and independently scrollable tag/language/topic lists.
    - Right full-width workspace (`flex-1 min-w-0 flex flex-col`):
      - Sticky frosted toolbar: Search input (`/` or `Cmd/Ctrl+K`), Sort dropdown, `Tag N shown...` + `Add to all` / `Remove`, plus a clean quick-filter capsule row (`Upgrade ready`, `In 7d cooldown`, `Unpinned tag`, `Untagged`, `Archived`, `Forks`, `Unstarred`) and accurate live denominator (`Showing X of Y starred`, excluding unstarred rows unless `Unstarred` is active).
      - Optional quiet `Cards | Compact` view toggle for rapid version auditing when desired, with the **shortest-column Masonry waterfall** as default.
      - Independently scrolling waterfall canvas (`display: flex` column buckets packed by shortest column, using measured `ResizeObserver` heights + purely **client-side** DOM windowing/virtualization over the single in-memory dataset fetched once on load — zero extra backend requests while scrolling, searching, sorting, or filtering) so variable-height cards pack with zero row-height voids and 5,000-star accounts stay fast.
  - **On-Demand Details Dialog (`max-w-6xl`, `90dvh`)**: Opens when clicking `Details` on any card; carries header tags + `+ Add tag` autocomplete and three tabs (`README`, `Releases & Cooldown`, `Notes`). The `Releases & Cooldown` tab displays the 3-slot version summary (`Running` | `Safe >= 7d` | `Latest`), one-click `Copy changelog`, version selector, and full release notes including emergency access to releases still inside the 7-day cooldown.
  - **Sign-in View (`/` — `transient` posture)**: Single centered white platter on the cool-mist ground with logo, one plain summary sentence, OAuth error alert when present, and one primary `Continue with GitHub` button.
- **URL state & finite-state modeling**:
  - Sync `tab`, `q`, `quick`, `tags`, `expr`, `sort`, `view`, `repo`, and `panel` to URL query parameters (`replaceState` while typing/filtering, `pushState` for tab or modal navigation) so refresh, shared links, and Back/Forward preserve exact context.
  - Use explicit discriminated unions (`idle | loading | ready | error | stale`) across data fetching, README loading, release loading, and sync polling.

## 3. Typography & Semantic Tokens

- **Typography**:
  - Sans UI & prose: `Geist, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", system-ui, sans-serif` (`W3C clreq` CJK-Latin balance, `text-wrap: balance` on headings, `text-wrap: pretty` on card descriptions and prose).
  - Monospace (versions, boolean queries, Markdown notes, code): `Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace`.
  - Apply `font-variant-numeric: tabular-nums` to all counters, star/fork metrics, dates, and tag counts.
- **Semantic color & surface tokens** (official Radix UI Colors v3 + Apple Blue, verified mathematically for WCAG 2.2 AA `>= 4.5:1` text and `>= 3.0:1` borders/marks):
  - **Light mode (primary)**:
    - `--bg-canvas`: `#F0F3F7` (daylight cool-mist card grid ground)
    - `--bg-surface`: `#FFFFFF` (cards, header, sidebar, modals)
    - `--bg-subtle`: `#F9F9FB` (Radix `slate-2`, topic pills, subtle hover, code blocks)
    - `--bg-frost`: `rgba(255, 255, 255, 0.86)` with `backdrop-filter: saturate(180%) blur(14px)` (sticky toolbar over scrolling cards)
    - `--ink-primary`: `#1C2024` (`16.39:1` on surface, `14.72:1` on canvas)
    - `--ink-secondary`: `#525866` (`7.13:1` on surface, `6.40:1` on canvas)
    - `--ink-muted`: `#60646C` (Radix `slate-11` — `5.94:1` on surface, `5.33:1` on canvas)
    - `--hairline`: `#D9D9E0` (Radix `slate-6` — card & section separators)
    - `--control-border`: `#80838D` (Radix `slate-10` — `3.79:1` on surface, `3.40:1` on canvas; inputs, selects, outline buttons)
    - `--accent`: `#0066CC` (`5.57:1` on surface, `5.06:1` on `#EEF5FC` custom-tag tint) / primary button fill `#0071E3` (`4.70:1` with `#FFFFFF`)
    - `--status-ready`: `#2A7E3B` (`5.07:1`) on `#F5FBF5` (`4.82:1`)
    - `--status-cooldown-dot`: `#AB6400` (`4.61:1`) with `#945600` ink on `#FEFBF3` (`5.66:1`)
    - `--status-risk`: `#CE2C31` (`5.21:1`) on `#FFF7F7` (`4.94:1`)
  - **Dark mode (supported)**:
    - `--bg-canvas`: `#111113`, `--bg-surface`: `#18191B`, `--bg-subtle`: `#212225`, `--ink-primary`: `#EDEEF0` (`15.15:1`), `--ink-muted`: `#B0B4BA` (`8.45:1`), `--control-border`: `#696E77` (`3.43:1`).
- **Geometry & targets**:
  - `--radius-card: 12px`, `--radius-modal: 14px`, `--radius-pill: 9999px` (quick filters, search bar, workspace switcher, custom tags, status badges).
  - Interactive targets `>= 24x24px` on desktop (`>= 40x40px` on touch), including card tag `×` buttons (compact visual glyph with generous hit padding).

## 4. Primitives, Engineering Baseline & Motion

- **Minimal Radix UI primitives only**: `Dialog`, `AlertDialog`, `Tabs`, `Select`, `DropdownMenu`, `Popover` — removing the 39 unused v0.dev components, duplicate `hooks/`, placeholder images, and ~30 unused npm dependencies so `npm ci` runs cleanly without `--legacy-peer-deps`.
- **Safe confirmation dialogs**: Replace all browser `window.confirm` and `window.prompt` calls (bulk tag apply/remove, global tag rename/merge/delete, prune unstarred) with accessible Radix `Dialog` / `AlertDialog` showing exact affected repository counts.
- **Zero shift & feedback-first motion**: `scrollbar-gutter: stable`, `0px` hover layout shift (cards use subtle border/shadow tint instead of layout jumps), `160–185ms cubic-bezier(0.22, 1, 0.36, 1)` transitions on compositor properties, `prefers-reduced-motion` honored, and IME-safe `Cmd/Ctrl + Enter` saving in Notes.
