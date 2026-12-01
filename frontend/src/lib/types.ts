/**
 * Single source of truth for frontend data shapes across Stars and Release Tracking.
 */

export interface User {
  id: number
  githubId: string
  username: string
  email?: string | null
  avatarUrl: string | null
}

export type UpgradeStatus =
  | 'upgrade_available'
  | 'cooldown'
  | 'up_to_date'
  | 'latest_tag_risk'
  | 'unknown'

export interface ReleaseWindow {
  tag: string
  version: string
  published_at: string | null
  age_days: number | null
  url: string | null
}

export interface ReleaseEvaluation {
  upgrade_status: UpgradeStatus
  update_available: boolean
  cooldown_days: number
  latest_version: string | null
  safe_version: string | null
  latest: ReleaseWindow | null
  safe: ReleaseWindow | null
}

export interface Release {
  id?: number
  tagName: string
  name: string | null
  body: string | null
  htmlUrl?: string | null
  publishedAt: string | null
  isPrerelease: boolean
  isDraft?: boolean
}

export interface Repository {
  id: number
  githubId: string
  name: string
  fullName: string
  description: string | null
  url: string
  customTags: string[]
  notes?: string | null
  starredAt: string | null
  language: string | null
  owner: string
  topics: string[]
  fork: boolean
  forksCount: number
  stargazersCount: number
  watchersCount: number
  defaultBranch: string | null
  isTemplate: boolean
  archived: boolean
  visibility: string
  pushedAt: string | null
  githubCreatedAt: string | null
  githubUpdatedAt: string | null
  isFollowed: boolean
  latestVersion: string | null
  currentlyUsedVersion: string | null
  updateAvailable: boolean
  hasReleases: boolean
  releasesLastFetched: string | null
  releasesFetchError?: string | null
  createdAt: string
  updatedAt: string
  UserId: number
  effectiveVersion: string | null
  evaluation?: ReleaseEvaluation | null
}

export interface TrackedRepository extends ReleaseEvaluation {
  id: number
  repo: string
  owner: string
  name: string
  url: string
  source: string | null
  notes: string | null
  customTags: string[]
  description: string | null
  language: string | null
  stargazersCount: number | null
  forksCount: number | null
  topics: string[]
  currentlyUsedVersion: string | null
  hasReleases: boolean
  releasesLastFetched: string | null
  releasesFetchError: string | null
  updatedAt: string
}

export interface SyncStatus {
  id: number | null
  status: 'pending' | 'in_progress' | 'completed' | 'failed'
  progress: number
  error: string | null
  startedAt: string | null
  updatedAt: string | null
  lastCompletedAt: string | null
}

export interface Stats {
  total: number
  followed: number
  unfollowed: number
  updatesAvailable: number
  archived: number
  untagged: number
  totalStars: number
}

export type WorkspaceTab = 'stars' | 'tracking'
export type ViewMode = 'cards' | 'compact'
export type ModalTab = 'releases' | 'readme' | 'notes'
export type SortKey =
  | 'starredAt-desc'
  | 'status-asc'
  | 'stargazersCount-desc'
  | 'pushedAt-desc'
  | 'forksCount-desc'
  | 'name-asc'

export type QuickFilterKey =
  | 'ready'
  | 'cooldown'
  | 'risk'
  | 'untagged'
  | 'archived'
  | 'forks'
  | 'unstarred'

export type AsyncState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; message: string }

/** Unified card model so Stars and Release Tracking share one Masonry & Card implementation. */
export interface WorkbenchCardItem {
  kind: WorkspaceTab
  key: string
  id: number
  owner: string
  name: string
  fullName: string
  url: string
  description: string | null
  source: string | null
  notes: string | null
  customTags: string[]
  topics: string[]
  language: string | null
  stargazersCount: number | null
  forksCount: number | null
  dateLabel: string
  sortDateMs: number
  pushedAtMs: number
  defaultBranch: string | null
  isFollowed: boolean
  archived: boolean
  fork: boolean
  currentlyUsedVersion: string | null
  latestVersion: string | null
  updateAvailable: boolean
  evaluation: ReleaseEvaluation | null
  fetchError: string | null
  rawStar?: Repository
  rawTracked?: TrackedRepository
}

export function compactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`
  return value.toLocaleString()
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never'
  const ts = new Date(iso).getTime()
  if (!Number.isFinite(ts)) return ''
  const diffMin = Math.round((Date.now() - ts) / 60000)
  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHours = Math.round(diffMin / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  return formatShortDate(iso)
}

export function itemTagSet(item: Pick<WorkbenchCardItem, 'customTags' | 'topics' | 'language'>): Set<string> {
  const tags = new Set<string>()
  for (const t of item.customTags || []) tags.add(t.toLowerCase())
  for (const t of item.topics || []) tags.add(t.toLowerCase())
  if (item.language) tags.add(item.language.toLowerCase())
  return tags
}
