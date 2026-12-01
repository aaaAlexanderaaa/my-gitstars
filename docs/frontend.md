# Frontend

A standalone **Vite + React 18 + TypeScript + Tailwind CSS + minimal Radix UI** multi-page
static application built into `frontend/build/`. Express serves the compiled HTML, CSS,
and hashed JS bundles directly — no SSR runtime and no second production port.

Design rationale, color tokens, and layout invariants live in
[docs/design/DESIGN.md](design/DESIGN.md) and [docs/design/workbench.md](design/workbench.md).

## Stack

| Concern | Choice |
| --- | --- |
| Build & Dev | Vite 6 (MPA entries: `/`, `/dashboard/`, `/404.html`) |
| UI & Language | React 18 + TypeScript 5 (`strict: true`) |
| Styling | Tailwind CSS 4 + layered semantic CSS (`tokens.css` → `shell.css` → component styles) |
| Accessible Primitives | Minimal Radix UI (`Dialog`, `AlertDialog`, `Tabs`) |
| Icons | `lucide-react` |
| Markdown | `react-markdown` + `remark-gfm` + `rehype-raw` + `rehype-sanitize` (no `style`) |
| Testing | Vitest over pure `src/lib/` modules |
| Package manager | Standard `npm ci` (zero `--legacy-peer-deps`) |

## Structure

```
frontend/
  index.html, dashboard/index.html, 404.html
  src/
    entries/
      login.tsx, dashboard.tsx
    pages/
      LoginPage.tsx              session check + GitHub OAuth sign-in
      DashboardPage.tsx          URL-synced Stars & Release Tracking workbench
    hooks/
      useWorkbenchData.ts        single-shot load into memory, smart sync polling, mutations
    components/
      AppHeader.tsx              workspace switcher, Sync progress bar, inline stats, theme
      FilterSidebar.tsx          256px faceted sidebar, boolean queries, 100+ tag search
      WorkspaceToolbar.tsx       sticky frosted search, sort, bulk tagging, quick filters
      MasonryBoard.tsx           shortest-column Masonry waterfall + client-side windowing
      CompactSplitView.tsx       Astral-style 3-column master-detail list + docked reader
      RepoCard.tsx               full-width descriptions, outlier clamps, inline tags, footer
      RepoDetailPane.tsx         shared README / Releases & Cooldown / Notes detail reader
      RepoDetailDrawer.tsx       right-side Radix fan-out drawer for Cards & narrow viewports
      ReleasesCooldownTab.tsx    3-tile Running / Safe (>=7d) / Latest view + changelog copy
      ManageTagsDialog.tsx       searchable Radix Dialog for tag rename/merge and deletion
      TrackRepoDialog.tsx        register non-starred owner/repo for release tracking
      ConfirmDialog.tsx          Radix AlertDialog replacing window.confirm
      MarkdownView.tsx           sanitized Markdown with defaultBranch relative URL rewriting
    lib/
      api.ts                     race-safe fetch wrapper & ApiError
      types.ts                   shared Stars & Release Tracking interfaces
      filter-expression.ts       recursive-descent boolean tag expression parser
      filter-repos.ts            unified filtering, sorting, and facet counting
      language-colors.ts         GitHub Linguist dot colors for rapid language scanning
      masonry.ts                 shortest-column waterfall packer (O(1) column drift)
      url-state.ts               bi-directional URL query serializer
      theme.ts                   persistent light/dark switcher
    styles/
      tokens.css, shell.css, controls.css, facets.css, cards.css, dialogs.css
```

## Data Flow & Performance

- **Single full fetch into memory**: Initial load calls `GET /api/repos?includeUnfollowed=true`,
  `GET /api/stats`, `GET /api/releases/evaluations`, `GET /api/tracking/repos`, and
  `GET /api/sync/status` once. Searching, sorting, 100+ tag faceting, boolean queries,
  and scrolling through 1,000+ repositories issue **zero extra backend requests**.
- **Client-side DOM windowing + shortest-column Masonry**: `MasonryBoard` slices the
  in-memory list in batches of 60 (`IntersectionObserver`) and packs cards into `1–6`
  equal-width flex columns computed by `ResizeObserver`, always placing the next sorted
  card into the shortest column. Even across 1,000+ repositories, column height drift
  stays within one card height so adjacent columns remain aligned in sort order.
- **Smart sync polling**: Polling runs every 3 seconds only while a star sync is
  `pending` or `in_progress` and stops immediately when idle.
- **URL state sync**: `tab`, `q`, `quick`, `tags`, `expr`, `sort`, `view`, `repo`, and
  `panel` sync with `window.history` so refresh, shared links, and Back/Forward preserve
  exact context.

## Filtering

- **Boolean expressions (`src/lib/filter-expression.ts`)**: Tokenized recursive-descent
  parser supporting `AND`, `OR`, `NOT`, `&`, `|`, `!`, parentheses, quoted tags, and
  dotted/hyphenated tags without ever evaluating code.
- **Unified filtering & sorting (`src/lib/filter-repos.ts`)**: Evaluates free-text search,
  quick filters (`ready`, `cooldown`, `risk`, `untagged`, `archived`, `forks`, `unstarred`),
  selected tags, boolean expressions, and dynamic facet counts over the in-memory list.

## Markdown Rendering

- **Sanitized Markdown (`src/components/MarkdownView.tsx`)**: Runs `rehype-sanitize`
  without `style`, opens links in a new tab with `rel="noopener noreferrer nofollow"`,
  and resolves relative links and images against `repo.defaultBranch` (falling back to
  `HEAD`).

## Theming

- **WCAG 2.2 AA tokens (`src/styles/tokens.css`)**: Uses Radix UI Colors v3 + Apple Blue
  with verified contrast in both light and dark modes; inline theme script in HTML
  prevents dark-mode flash before React mounts.

## Verification

### Why type checking is on

`tsc --noEmit` (`strict: true`) and ESLint run on every build and CI check so shared
API/UI interfaces in `src/lib/types.ts` stay aligned across Stars and Release Tracking.

```bash
cd frontend
npm run typecheck
npm run lint
npm test
npm run build
```
