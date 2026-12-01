---
doc_type: design-surface
status: current
authority: guidance
---

# Workbench Surface Design (`Stars` Waterfall Masonry & `Release Tracking`)

This document specifies the shortest-column Masonry waterfall layout, outlier card guards, high-tag-scale ergonomics, URL parameters, state matrix, and verification checklist for `/dashboard/` under [docs/design/DESIGN.md](DESIGN.md). Interactive preview: [docs/design/preview.html](preview.html).

## 1. Reader Task & Dominant Workflow

- **First-30-second question**:
  - On **Stars**: "Find repositories by description, tag/topic fingerprint, or boolean query; tag single cards inline or tag the whole filtered result set at once; open README/Changelog/Notes only when needed."
  - On **Release Tracking**: "See which tracked open-source tools have cleared the 7-day supply-chain cooldown (`Upgrade ready`), which are still cooling down (`Cooldown X/7d`), and which still use risky unpinned tags (`Unpinned tag`)."
- **Why shortest-column Masonry waterfall is the default (over rigid CSS Grid or CSS `column-count`)**:
  - Repository cards vary sharply in natural height: a bare utility repo with no description and zero tags is ~`115px` tall, while a richly documented tool with a 6-line description, 8 custom tags, and 4 topics is ~`290–420px` tall.
  - Rigid CSS Grid synchronizes every card in a row to the tallest sibling, creating large empty vertical gaps whenever a tall card sits beside shorter ones. CSS `column-count` breaks top-down sort order (item `#2` renders below `#1` instead of beside it), reshuffles every card on pagination, and clips shadows/popovers across column breaks.
  - **Shortest-column Flex Masonry** splits the full canvas width (`~1184px` at `1440px`, `~1664px` at `1920px`) into `N` equal-width flex columns (`gap: 14px`, computed via `ResizeObserver` from `minColWidth = 316px`) and assigns each sorted card sequentially to whichever column currently has the smallest accumulated height (using cached `ResizeObserver` measurements with deterministic fallback estimation). Top items always appear left-to-right, shorter cards pack seamlessly beside tall outliers with zero row gaps, pagination appends cleanly to the shortest columns, and inline card expansion (`Show more`, `+N` tags, inline `+` editor) pushes down only its own column without disturbing neighbors.
  - Heavy reading (README, multi-version changelog comparison, Markdown notes) opens on demand in a large centered Radix `Dialog` (`max-w-6xl`, `90dvh`) and closes via `Esc` returning focus to the card's `Details` button.

## 2. Outlier Card Guards & High-Tag-Scale Ergonomics (100+ Custom Tags, 1,000+ Topics)

1. **Outlier length protection on individual cards**:
   - **Descriptions**: Show 1–6 lines completely untruncated; when an abnormally long description exceeds 6 lines, soft-clamp with an inline `Show more` / `Show less` button right on the card so a 15-line paragraph cannot hijack an entire column while keeping every word accessible in place.
   - **Custom tags & GitHub topics**: Display up to **8 custom tags** (soft Apple Blue pills, active filter matches promoted first, inline `×` remove) and **4 GitHub topics** (neutral slate pills, matches promoted first); collapse excess tags/topics behind `+N` inline chips that expand in place within the card's masonry column.
   - **Long unbroken tokens**: Apply `overflow-wrap: anywhere` on repo titles and descriptions and `min-width: 0; flex: 1 1 0` on every masonry column so unbroken strings never distort column widths.
2. **Sticky sidebar controls**: Keep the boolean expression bar (`(react OR vue) NOT old`), `Search tags...`, and `Manage custom tags` pinned at the top of the `256px` sidebar so long tag lists never push search out of reach.
3. **Faceted collapsible groups with Top-10 cap & pinned selections**: `Custom tags` and `Languages` display selected items pinned at the top plus the top 10 items by frequency in the current filtered result set (`Show all N` expands inline); `Topics` defaults to collapsed until searched or expanded, and empty groups hide automatically while searching.
4. **Searchable `Manage custom tags` Dialog**: Replaces inline per-row edit/trash clutter and native `window.prompt`/`confirm` with one searchable Radix `Dialog` showing exact repo counts, inline rename/merge, and scoped deletion confirmation.
5. **Toolbar result-set bulk tagging preserved**: `Tag N shown...` + `Add to all` / `Remove` sits directly in the sticky toolbar with frequency-sorted tag autocomplete and a Radix `AlertDialog` showing the exact count of affected repositories.

## 3. Responsive Breakpoints

| Viewport | Masonry columns | Filter sidebar | Details modal |
|---|---|---|---|
| **Ultrawide (`>= 1680px`)** | 4–5 columns (`minColWidth = 316px`, `gap = 14px`) | Fixed `256px` left sidebar | Centered `max-w-6xl`, `90dvh` |
| **Desktop (`1280–1679px`)** | 3 columns | Fixed `256px` left sidebar | Centered `max-w-6xl`, `90dvh` |
| **Half-screen (`760–1279px`)** | 2 columns | Fixed `256px` at `>= 1024px`; slide-over sheet at `760–1023px` | `94vw`, `90dvh` |
| **Mobile (`360–759px`)** | 1 column (`0px` horizontal overflow) | Slide-over filter sheet via `Filters` button | Full-screen `100dvh` sheet, `>= 40px` targets |

## 4. URL State Contract

| Query param | Meaning | History mode |
|---|---|---|
| `tab` | `stars` (default) or `tracking` | `pushState` |
| `q` | Free-text search across name, description, notes | `replaceState` |
| `quick` | Comma-separated quick filters (`ready`, `cooldown`, `risk`, `untagged`, `archived`, `forks`, `unstarred`) | `replaceState` |
| `tags` | Comma-separated active tags/languages/topics | `replaceState` |
| `expr` | Active boolean filter expressions | `replaceState` |
| `sort` | `starredAt-desc` (default), `pushedAt-desc`, `stars-desc`, `forks-desc`, `name-asc`, `status-asc` | `replaceState` |
| `view` | `cards` (default) or `compact` | `replaceState` |
| `repo` | Opened Details modal repository ID or `owner/repo` slug | `pushState` |
| `panel` | Active modal tab: `readme`, `releases`, or `notes` | `replaceState` |

## 5. Complete State Matrix & Browser Verification

- **States**: Delayed skeleton cards (`200ms`) on initial load; stale cards stay interactive while syncing (`2px` top progress line, polling stops when idle); empty states with plain explanation and direct `[Sync]` or `[Clear filters]` action; inline error banner with `[Retry]`; `401` redirects cleanly to `/`.
- **Pre-delivery browser check**: Verify bare default URL (`/dashboard/` and `/`) in live Chrome across `1440px`, `780px` half-screen, `390px` mobile, and `200%` zoom, scrolling top/middle/bottom and exercising card `+`/`×` tagging, toolbar bulk tagging, filter sidebar search, `Manage custom tags` dialog, and `Details` modal tabs (`README` / `Releases & Cooldown` / `Notes`) with `Esc` focus return.
