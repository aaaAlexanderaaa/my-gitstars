import { describe, expect, it } from 'vitest'
import {
  computeFacetBuckets,
  filterAndSortItems,
  starRepoToCard,
  trackedRepoToCard,
} from '@/lib/filter-repos'
import { parseFilterExpression } from '@/lib/filter-expression'
import type { Repository, TrackedRepository } from '@/lib/types'

function makeStar(overrides: Partial<Repository> = {}): Repository {
  return {
    id: 1,
    githubId: '100',
    name: 'traefik',
    fullName: 'traefik/traefik',
    description: 'Reverse proxy',
    url: 'https://github.com/traefik/traefik',
    customTags: ['infra', 'proxy'],
    notes: 'Edge router',
    starredAt: '2026-11-19T00:00:00.000Z',
    language: 'Go',
    owner: 'traefik',
    topics: ['reverse-proxy', 'docker'],
    fork: false,
    forksCount: 5200,
    stargazersCount: 53400,
    watchersCount: 100,
    defaultBranch: 'master',
    isTemplate: false,
    archived: false,
    visibility: 'public',
    pushedAt: '2026-11-28T00:00:00.000Z',
    githubCreatedAt: null,
    githubUpdatedAt: null,
    isFollowed: true,
    latestVersion: 'v3.4.0',
    currentlyUsedVersion: 'v3.2.1',
    updateAvailable: true,
    hasReleases: true,
    releasesLastFetched: '2026-11-30T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
    UserId: 1,
    effectiveVersion: 'v3.2.1',
    ...overrides,
  }
}

describe('filterAndSortItems and facet counting', () => {
  it('hides unstarred repos by default and shows them only when unstarred filter is active', () => {
    const cards = [
      starRepoToCard(makeStar({ id: 1, isFollowed: true })),
      starRepoToCard(makeStar({ id: 2, name: 'old', fullName: 'a/old', isFollowed: false })),
    ]
    expect(filterAndSortItems(cards, {}).map((c) => c.id)).toEqual([1])
    expect(filterAndSortItems(cards, { quickFilters: ['unstarred'] }).map((c) => c.id)).toEqual([2])
  })

  it('filters by cooldown quick states, search, tags, and boolean expressions', () => {
    const ready = starRepoToCard(makeStar({ id: 1 }), {
      upgrade_status: 'upgrade_available',
      update_available: true,
      cooldown_days: 7,
      latest_version: '3.4.0',
      safe_version: '3.3.2',
      latest: null,
      safe: null,
    })
    const cooling = starRepoToCard(makeStar({ id: 2, name: 'caddy', fullName: 'caddyserver/caddy', customTags: ['proxy'] }), {
      upgrade_status: 'cooldown',
      update_available: false,
      cooldown_days: 7,
      latest_version: '2.9.1',
      safe_version: '2.9.0',
      latest: null,
      safe: null,
    })
    const cards = [ready, cooling]

    expect(filterAndSortItems(cards, { quickFilters: ['ready'] }).map((c) => c.id)).toEqual([1])
    expect(filterAndSortItems(cards, { quickFilters: ['cooldown'] }).map((c) => c.id)).toEqual([2])
    expect(
      filterAndSortItems(cards, {
        advancedFilters: [{ id: '0', raw: 'proxy NOT infra', node: parseFilterExpression('proxy NOT infra')! }],
      }).map((c) => c.id),
    ).toEqual([2])
  })

  it('sorts tracked repositories by release priority (risk -> ready -> cooldown -> up_to_date)', () => {
    const mk = (id: number, status: TrackedRepository['upgrade_status']): TrackedRepository => ({
      id,
      repo: `org/r${id}`,
      owner: 'org',
      name: `r${id}`,
      url: `https://github.com/org/r${id}`,
      source: 'compose',
      notes: null,
      customTags: [],
      description: null,
      language: 'Go',
      stargazersCount: 100,
      forksCount: 10,
      topics: [],
      currentlyUsedVersion: '1.0.0',
      hasReleases: true,
      releasesLastFetched: '2026-11-30T00:00:00.000Z',
      releasesFetchError: null,
      updatedAt: '2026-11-30T00:00:00.000Z',
      upgrade_status: status,
      update_available: status === 'upgrade_available',
      cooldown_days: 7,
      latest_version: '1.1.0',
      safe_version: '1.1.0',
      latest: null,
      safe: null,
    })

    const cards = [
      trackedRepoToCard(mk(1, 'up_to_date')),
      trackedRepoToCard(mk(2, 'cooldown')),
      trackedRepoToCard(mk(3, 'latest_tag_risk')),
      trackedRepoToCard(mk(4, 'upgrade_available')),
    ]
    const sorted = filterAndSortItems(cards, { sort: 'status-asc' })
    expect(sorted.map((c) => c.id)).toEqual([3, 4, 2, 1])

    const facets = computeFacetBuckets(cards, cards)
    expect(facets.languages).toEqual([['Go', 4]])
  })
})
