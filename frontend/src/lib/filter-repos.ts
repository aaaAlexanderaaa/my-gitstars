/**
 * Pure filtering, sorting, facet counting, and card normalization across
 * both Stars and Release Tracking workspaces.
 */
import { evaluateFilterNode, type FilterNode } from './filter-expression'
import {
  formatRelativeTime,
  formatShortDate,
  itemTagSet,
  type QuickFilterKey,
  type ReleaseEvaluation,
  type Repository,
  type SortKey,
  type TrackedRepository,
  type UpgradeStatus,
  type WorkbenchCardItem,
} from './types'

export interface FilterCriteria {
  searchQuery?: string
  selectedTags?: string[]
  advancedFilters?: Array<{ id: string; raw: string; node: FilterNode }>
  quickFilters?: QuickFilterKey[]
  sort?: SortKey
}

const STATUS_PRIORITY: Record<UpgradeStatus, number> = {
  latest_tag_risk: 0,
  upgrade_available: 1,
  cooldown: 2,
  up_to_date: 3,
  unknown: 4,
}

function toMs(iso: string | null | undefined): number {
  if (!iso) return 0
  const parsed = new Date(iso).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

export function effectiveStatus(item: WorkbenchCardItem): UpgradeStatus {
  if (item.evaluation) return item.evaluation.upgrade_status
  if (item.updateAvailable) return 'upgrade_available'
  return 'unknown'
}

export function starRepoToCard(
  repo: Repository,
  evaluation?: ReleaseEvaluation | null,
): WorkbenchCardItem {
  return {
    kind: 'stars',
    key: `star:${repo.id}`,
    id: repo.id,
    owner: repo.owner,
    name: repo.name,
    fullName: repo.fullName,
    url: repo.url,
    description: repo.description,
    source: null,
    notes: repo.notes ?? null,
    customTags: repo.customTags || [],
    topics: repo.topics || [],
    language: repo.language,
    stargazersCount: repo.stargazersCount,
    forksCount: repo.forksCount,
    dateLabel: formatShortDate(repo.starredAt),
    sortDateMs: toMs(repo.starredAt),
    pushedAtMs: toMs(repo.pushedAt),
    defaultBranch: repo.defaultBranch,
    isFollowed: repo.isFollowed,
    archived: repo.archived,
    fork: repo.fork,
    currentlyUsedVersion: repo.currentlyUsedVersion,
    latestVersion: repo.latestVersion,
    updateAvailable: evaluation ? evaluation.update_available : repo.updateAvailable,
    evaluation: evaluation ?? repo.evaluation ?? null,
    fetchError: repo.releasesFetchError ?? null,
    rawStar: repo,
  }
}

export function trackedRepoToCard(repo: TrackedRepository): WorkbenchCardItem {
  const evalObj: ReleaseEvaluation = {
    upgrade_status: repo.upgrade_status,
    update_available: repo.update_available,
    cooldown_days: repo.cooldown_days,
    latest_version: repo.latest_version,
    safe_version: repo.safe_version,
    latest: repo.latest,
    safe: repo.safe,
  }
  return {
    kind: 'tracking',
    key: `tracked:${repo.id}`,
    id: repo.id,
    owner: repo.owner,
    name: repo.name,
    fullName: repo.repo,
    url: repo.url,
    description: repo.description,
    source: repo.source,
    notes: repo.notes,
    customTags: repo.customTags || [],
    topics: repo.topics || [],
    language: repo.language,
    stargazersCount: repo.stargazersCount,
    forksCount: repo.forksCount,
    dateLabel: repo.releasesLastFetched ? `Checked ${formatRelativeTime(repo.releasesLastFetched)}` : 'Not checked',
    sortDateMs: toMs(repo.updatedAt),
    pushedAtMs: toMs(repo.latest?.published_at),
    defaultBranch: null,
    isFollowed: true,
    archived: false,
    fork: false,
    currentlyUsedVersion: repo.currentlyUsedVersion,
    latestVersion: repo.latest?.tag ?? null,
    updateAvailable: repo.update_available,
    evaluation: evalObj,
    fetchError: repo.releasesFetchError,
    rawTracked: repo,
  }
}

export function matchesCriteria(item: WorkbenchCardItem, criteria: FilterCriteria): boolean {
  const quick = criteria.quickFilters ?? []

  if (item.kind === 'stars') {
    const wantsUnstarred = quick.includes('unstarred')
    if (wantsUnstarred ? item.isFollowed : !item.isFollowed) return false
    if (quick.includes('archived') && !item.archived) return false
    if (quick.includes('forks') && !item.fork) return false
  }

  const status = effectiveStatus(item)
  if (quick.includes('ready') && status !== 'upgrade_available') return false
  if (quick.includes('cooldown') && status !== 'cooldown') return false
  if (quick.includes('risk') && status !== 'latest_tag_risk') return false
  if (quick.includes('untagged') && item.customTags.length > 0) return false

  const query = (criteria.searchQuery ?? '').trim().toLowerCase()
  if (query) {
    const hay = `${item.fullName} ${item.description ?? ''} ${item.notes ?? ''} ${item.source ?? ''}`.toLowerCase()
    if (!hay.includes(query)) return false
  }

  const selected = criteria.selectedTags ?? []
  const advanced = criteria.advancedFilters ?? []
  if (selected.length > 0 || advanced.length > 0) {
    const tags = itemTagSet(item)
    for (const tag of selected) {
      if (!tags.has(tag.toLowerCase())) return false
    }
    for (const expr of advanced) {
      if (!evaluateFilterNode(expr.node, tags)) return false
    }
  }

  return true
}

export function filterAndSortItems(
  items: WorkbenchCardItem[],
  criteria: FilterCriteria,
): WorkbenchCardItem[] {
  const sort = criteria.sort ?? 'starredAt-desc'
  return items
    .filter((item) => matchesCriteria(item, criteria))
    .sort((a, b) => {
      let diff = 0
      switch (sort) {
        case 'status-asc':
          diff = STATUS_PRIORITY[effectiveStatus(a)] - STATUS_PRIORITY[effectiveStatus(b)]
          if (diff === 0) diff = (b.stargazersCount ?? 0) - (a.stargazersCount ?? 0)
          break
        case 'stargazersCount-desc':
          diff = (b.stargazersCount ?? 0) - (a.stargazersCount ?? 0)
          break
        case 'forksCount-desc':
          diff = (b.forksCount ?? 0) - (a.forksCount ?? 0)
          break
        case 'pushedAt-desc':
          diff = b.pushedAtMs - a.pushedAtMs
          break
        case 'name-asc':
          diff = a.fullName.localeCompare(b.fullName)
          break
        case 'starredAt-desc':
        default:
          diff = b.sortDateMs - a.sortDateMs
          break
      }
      return diff || a.id - b.id
    })
}

export interface FacetBuckets {
  customTags: Array<[string, number]>
  languages: Array<[string, number]>
  topics: Array<[string, number]>
}

export function computeFacetBuckets(
  filteredItems: WorkbenchCardItem[],
  allItems: WorkbenchCardItem[],
  knownCustomTags: string[] = [],
): FacetBuckets {
  const customCounts = new Map<string, number>()
  const langCounts = new Map<string, number>()
  const topicCounts = new Map<string, number>()

  for (const tag of knownCustomTags) customCounts.set(tag, 0)
  for (const item of allItems) {
    for (const tag of item.customTags) {
      if (!customCounts.has(tag)) customCounts.set(tag, 0)
    }
  }

  for (const item of filteredItems) {
    const customLower = new Set(item.customTags.map((t) => t.toLowerCase()))
    for (const tag of item.customTags) {
      customCounts.set(tag, (customCounts.get(tag) ?? 0) + 1)
    }
    if (item.language) {
      langCounts.set(item.language, (langCounts.get(item.language) ?? 0) + 1)
    }
    for (const topic of item.topics) {
      if (!customLower.has(topic.toLowerCase())) {
        topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1)
      }
    }
  }

  const sortDesc = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0])
  return {
    customTags: Array.from(customCounts.entries()).filter(([, c]) => c > 0 || knownCustomTags.length > 0).sort(sortDesc),
    languages: Array.from(langCounts.entries()).sort(sortDesc),
    topics: Array.from(topicCounts.entries()).sort(sortDesc),
  }
}
