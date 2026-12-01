/**
 * Bi-directional URL query state serializer for the workbench.
 * Keeps refresh, bookmarking, shared URLs, and Back/Forward in sync.
 */
import type { ModalTab, QuickFilterKey, SortKey, ViewMode, WorkspaceTab } from './types'

export interface WorkbenchUrlState {
  tab: WorkspaceTab
  q: string
  quick: QuickFilterKey[]
  tags: string[]
  expr: string[]
  sort: SortKey
  view: ViewMode
  repo: string | null
  panel: ModalTab
}

const VALID_QUICK = new Set<QuickFilterKey>([
  'ready',
  'cooldown',
  'risk',
  'untagged',
  'archived',
  'forks',
  'unstarred',
])

const VALID_SORTS = new Set<SortKey>([
  'starredAt-desc',
  'status-asc',
  'stargazersCount-desc',
  'pushedAt-desc',
  'forksCount-desc',
  'name-asc',
])

const VALID_PANELS = new Set<ModalTab>(['releases', 'readme', 'notes'])

export function defaultPanelForTab(tab: WorkspaceTab): ModalTab {
  return tab === 'tracking' ? 'releases' : 'readme'
}

export const DEFAULT_URL_STATE: WorkbenchUrlState = {
  tab: 'stars',
  q: '',
  quick: [],
  tags: [],
  expr: [],
  sort: 'starredAt-desc',
  view: 'cards',
  repo: null,
  panel: 'readme',
}

export function parseUrlState(search: string): WorkbenchUrlState {
  const params = new URLSearchParams(search)
  const tab: WorkspaceTab = params.get('tab') === 'tracking' ? 'tracking' : 'stars'
  const q = params.get('q') ?? ''
  const quick = (params.get('quick') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is QuickFilterKey => VALID_QUICK.has(s as QuickFilterKey))
  const tags = (params.get('tags') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const expr = params.getAll('expr').map((s) => s.trim()).filter(Boolean)
  const rawSort = params.get('sort') as SortKey | null
  const sort: SortKey = rawSort && VALID_SORTS.has(rawSort) ? rawSort : 'starredAt-desc'
  const view: ViewMode = params.get('view') === 'compact' ? 'compact' : 'cards'
  const repo = params.get('repo')?.trim() || null
  const rawPanel = params.get('panel') as ModalTab | null
  const panel: ModalTab = rawPanel && VALID_PANELS.has(rawPanel) ? rawPanel : defaultPanelForTab(tab)

  return { tab, q, quick, tags, expr, sort, view, repo, panel }
}

export function serializeUrlState(state: WorkbenchUrlState): string {
  const params = new URLSearchParams()
  const defaultPanel = defaultPanelForTab(state.tab)
  if (state.tab !== 'stars') params.set('tab', state.tab)
  if (state.q.trim()) params.set('q', state.q.trim())
  if (state.quick.length > 0) params.set('quick', state.quick.join(','))
  if (state.tags.length > 0) params.set('tags', state.tags.join(','))
  for (const e of state.expr) {
    if (e.trim()) params.append('expr', e.trim())
  }
  if (state.sort !== 'starredAt-desc') params.set('sort', state.sort)
  if (state.view !== 'cards') params.set('view', state.view)
  if (state.repo) {
    params.set('repo', state.repo)
    if (state.panel !== defaultPanel) params.set('panel', state.panel)
  } else if (state.view === 'compact' && state.panel !== defaultPanel) {
    params.set('panel', state.panel)
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function writeUrlState(state: WorkbenchUrlState, mode: 'replace' | 'push' = 'replace'): void {
  if (typeof window === 'undefined') return
  const next = `${window.location.pathname}${serializeUrlState(state)}`
  const current = `${window.location.pathname}${window.location.search}`
  if (next === current) return
  if (mode === 'push') {
    window.history.pushState(null, '', next)
  } else {
    window.history.replaceState(null, '', next)
  }
}
