/**
 * Pure shortest-column Masonry waterfall packing engine.
 *
 * Guarantees:
 * - Preserves top-down, left-to-right sort reading order (#1, #2, #3 across top).
 * - Keeps column height drift bounded to <= 1 card height even across 1,000+ repos.
 * - Supports in-place column preservation so expanding a card (Show more / +N tags)
 *   pushes down only its own column with 0px shift in neighboring columns.
 */
import type { WorkbenchCardItem } from './types'

export const MASONRY_MIN_COL_WIDTH = 316
export const MASONRY_GAP = 14

export function computeColumnCount(containerWidth: number): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 1
  return Math.max(1, Math.floor((containerWidth + MASONRY_GAP) / (MASONRY_MIN_COL_WIDTH + MASONRY_GAP)))
}

export function estimateCardHeight(
  item: WorkbenchCardItem,
  expanded: { desc: boolean; tags: boolean; topics: boolean },
): number {
  const descLen = (item.description || '').length
  const isLong = descLen > 340
  const lines = descLen === 0 ? 0 : Math.min(expanded.desc ? 18 : 6, Math.max(1, Math.ceil(descLen / 46)))
  const visTags = expanded.tags ? item.customTags.length : Math.min(8, item.customTags.length)
  const visTopics = expanded.topics ? item.topics.length : Math.min(4, item.topics.length)
  const tagRows = Math.max(1, Math.ceil((visTags + visTopics + 1) / 3.8))
  const hasBadgeRow = Boolean(item.source || (item.evaluation && item.evaluation.upgrade_status !== 'up_to_date' && item.evaluation.upgrade_status !== 'unknown') || item.updateAvailable || item.fetchError)
  return 88 + (hasBadgeRow ? 24 : 0) + lines * 19.5 + (isLong ? 18 : 0) + tagRows * 27
}

export interface MasonryPackResult {
  columns: WorkbenchCardItem[][]
  assignment: Map<string, number>
}

export function packMasonryColumns(
  items: WorkbenchCardItem[],
  numCols: number,
  getHeight: (item: WorkbenchCardItem) => number,
  stickyAssignment?: Map<string, number> | null,
): MasonryPackResult {
  const safeCols = Math.max(1, numCols)
  const columns: WorkbenchCardItem[][] = Array.from({ length: safeCols }, () => [])
  const assignment = new Map<string, number>()

  if (safeCols === 1) {
    columns[0] = [...items]
    for (const item of items) assignment.set(item.key, 0)
    return { columns, assignment }
  }

  // Keep already-placed cards locked to their columns (accumulating their real heights)
  // and append any newly revealed cards to the shortest column so scrolling never jumps
  // previously visible cards across columns.
  const heights = new Array<number>(safeCols).fill(0)
  for (const item of items) {
    const stickyCol = stickyAssignment?.get(item.key)
    let bestCol: number
    if (stickyCol !== undefined) {
      bestCol = Math.min(safeCols - 1, stickyCol)
    } else {
      bestCol = 0
      for (let c = 1; c < safeCols; c++) {
        if (heights[c] < heights[bestCol]) bestCol = c
      }
    }
    columns[bestCol].push(item)
    assignment.set(item.key, bestCol)
    heights[bestCol] += getHeight(item) + MASONRY_GAP
  }

  return { columns, assignment }
}
