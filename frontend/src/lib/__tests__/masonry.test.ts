import { describe, expect, it } from 'vitest'
import { computeColumnCount, MASONRY_GAP, packMasonryColumns } from '@/lib/masonry'
import type { WorkbenchCardItem } from '@/lib/types'

function makeItem(index: number): WorkbenchCardItem {
  return {
    kind: 'stars',
    key: `star:${index}`,
    id: index,
    owner: 'org',
    name: `repo-${index}`,
    fullName: `org/repo-${index}`,
    url: `https://github.com/org/repo-${index}`,
    description: 'desc',
    source: null,
    notes: null,
    customTags: [],
    topics: [],
    language: 'Go',
    stargazersCount: 100,
    forksCount: 10,
    dateLabel: 'Nov 30, 2026',
    sortDateMs: 1000 - index,
    pushedAtMs: 0,
    defaultBranch: 'main',
    isFollowed: true,
    archived: false,
    fork: false,
    currentlyUsedVersion: null,
    latestVersion: null,
    updateAvailable: false,
    evaluation: null,
    fetchError: null,
  }
}

describe('shortest-column Masonry waterfall engine', () => {
  it('computes responsive column counts across mobile, half-screen, desktop, and ultrawide', () => {
    expect(computeColumnCount(350)).toBe(1)
    expect(computeColumnCount(748)).toBe(2)
    expect(computeColumnCount(1152)).toBe(3)
    expect(computeColumnCount(1632)).toBe(4)
    expect(computeColumnCount(1640)).toBe(5)
    expect(computeColumnCount(2020)).toBe(6)
  })

  it('packs 1,000 variable-height repositories with O(1) column drift and preserves top-row sort order', () => {
    const items = Array.from({ length: 1000 }, (_, i) => makeItem(i + 1))
    const heights = new Map<string, number>()
    items.forEach((item, idx) => {
      // Deterministic mix of short (130px), medium (220px), and extreme outlier (480px) cards.
      const h = idx % 17 === 0 ? 480 : idx % 3 === 0 ? 130 : 220
      heights.set(item.key, h)
    })

    const { columns, assignment } = packMasonryColumns(items, 3, (item) => heights.get(item.key)!)

    // First 3 sorted items appear left-to-right across the top row.
    expect(columns[0][0].id).toBe(1)
    expect(columns[1][0].id).toBe(2)
    expect(columns[2][0].id).toBe(3)

    // Total column heights stay within 1 max card height even across 1,000 items.
    const colTotals = columns.map((col) =>
      col.reduce((sum, item) => sum + heights.get(item.key)! + MASONRY_GAP, 0),
    )
    const spread = Math.max(...colTotals) - Math.min(...colTotals)
    expect(spread).toBeLessThanOrEqual(480 + MASONRY_GAP)

    // In-place sticky assignment keeps every item in its existing column when one expands.
    heights.set(items[0].key, 700)
    const inPlace = packMasonryColumns(items, 3, (item) => heights.get(item.key)!, assignment)
    expect(inPlace.columns[0].map((i) => i.id)).toEqual(columns[0].map((i) => i.id))
    expect(inPlace.columns[1].map((i) => i.id)).toEqual(columns[1].map((i) => i.id))
  })

  it('keeps existing 60 cards in their columns and balances appended 60 cards using measured heights', () => {
    const allItems = Array.from({ length: 120 }, (_, i) => makeItem(i + 1))
    const estimated = new Map<string, number>()
    const measured = new Map<string, number>()
    allItems.forEach((item, idx) => {
      estimated.set(item.key, 200)
      // Simulate real DOM heights differing substantially from estimates on column 0 items.
      measured.set(item.key, idx % 3 === 0 ? 340 : 160)
    })

    const initial = packMasonryColumns(allItems.slice(0, 60), 3, (item) => estimated.get(item.key)!)
    const appended = packMasonryColumns(
      allItems,
      3,
      (item) => measured.get(item.key)!,
      initial.assignment,
    )

    // None of the first 60 cards may jump columns when the next 60 are appended.
    for (const item of allItems.slice(0, 60)) {
      expect(appended.assignment.get(item.key)).toBe(initial.assignment.get(item.key))
    }

    // The newly appended 60 cards should compensate for the heavier real heights of column 0.
    const finalHeights = appended.columns.map((col) =>
      col.reduce((sum, item) => sum + measured.get(item.key)! + MASONRY_GAP, 0),
    )
    expect(Math.max(...finalHeights) - Math.min(...finalHeights)).toBeLessThanOrEqual(340 + MASONRY_GAP)
  })
})
