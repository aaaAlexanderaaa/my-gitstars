import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  computeColumnCount,
  estimateCardHeight,
  packMasonryColumns,
} from '@/lib/masonry'
import type { ModalTab, WorkbenchCardItem } from '@/lib/types'
import { RepoCard } from './RepoCard'

const CLIENT_WINDOW_STEP = 60

interface MasonryBoardProps {
  items: WorkbenchCardItem[]
  totalInScope: number
  selectedKey?: string | null
  loading: boolean
  emptyTitle: string
  emptyActionLabel?: string
  onEmptyAction?: () => void
  selectedTags: string[]
  tagSuggestions: string[]
  onToggleFilterTag: (tag: string) => void
  onAddTag: (item: WorkbenchCardItem, tag: string) => Promise<void>
  onRemoveTag: (item: WorkbenchCardItem, tag: string) => Promise<void>
  onOpenDetails: (item: WorkbenchCardItem, preferredTab?: ModalTab) => void
}

export function MasonryBoard({
  items,
  totalInScope,
  selectedKey = null,
  loading,
  emptyTitle,
  emptyActionLabel,
  onEmptyAction,
  selectedTags,
  tagSuggestions,
  onToggleFilterTag,
  onAddTag,
  onRemoveTag,
  onOpenDetails,
}: MasonryBoardProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)

  const [colCount, setColCount] = useState(3)
  const [visibleLimit, setVisibleLimit] = useState(CLIENT_WINDOW_STEP)
  const [expandedDescs, setExpandedDescs] = useState<Set<string>>(() => new Set())
  const [expandedTags, setExpandedTags] = useState<Set<string>>(() => new Set())
  const [expandedTopics, setExpandedTopics] = useState<Set<string>>(() => new Set())

  const measuredHeightsRef = useRef<Map<string, number>>(new Map())
  const stickyAssignRef = useRef<Map<string, number>>(new Map())
  const lastOrderSigRef = useRef<string>('')
  const lastColCountRef = useRef<number>(0)
  const cardNodesRef = useRef<Map<string, HTMLElement>>(new Map())

  const selectedTagsLower = useMemo(
    () => new Set(selectedTags.map((t) => t.toLowerCase())),
    [selectedTags],
  )

  const orderSig = useMemo(() => items.map((i) => i.key).join(','), [items])

  // Reset purely client-side DOM window when filter/sort list changes (0 network calls).
  useEffect(() => {
    setVisibleLimit(CLIENT_WINDOW_STEP)
  }, [orderSig])

  // Measure workspace width dynamically via ResizeObserver to compute waterfall column count.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => {
      const pad = window.innerWidth <= 759 ? 20 : 32
      const next = computeColumnCount(Math.max(280, el.clientWidth - pad))
      setColCount((prev) => (prev === next ? prev : next))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Purely client-side IntersectionObserver advancing the local slice over in-memory items.
  useEffect(() => {
    const node = sentinelRef.current
    if (!node || visibleLimit >= items.length || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(items.length, prev + CLIENT_WINDOW_STEP))
        }
      },
      { root: scrollRef.current, rootMargin: '420px' },
    )
    io.observe(node)
    return () => io.disconnect()
  }, [items.length, visibleLimit])

  const windowedItems = useMemo(
    () => items.slice(0, visibleLimit),
    [items, visibleLimit],
  )

  const { columns } = useMemo(() => {
    const freshOrder = orderSig !== lastOrderSigRef.current || colCount !== lastColCountRef.current
    const sticky = !freshOrder && stickyAssignRef.current.size > 0 ? stickyAssignRef.current : null

    const packed = packMasonryColumns(
      windowedItems,
      colCount,
      (item) => {
        const cached = measuredHeightsRef.current.get(item.key)
        if (cached !== undefined) return cached
        return estimateCardHeight(item, {
          desc: expandedDescs.has(item.key),
          tags: expandedTags.has(item.key),
          topics: expandedTopics.has(item.key),
        })
      },
      sticky,
    )

    lastOrderSigRef.current = orderSig
    lastColCountRef.current = colCount
    stickyAssignRef.current = packed.assignment
    return packed
  }, [windowedItems, colCount, orderSig, expandedDescs, expandedTags, expandedTopics])

  // Record actual rendered card heights so subsequent scroll appends balance against real DOM heights.
  useLayoutEffect(() => {
    if (colCount <= 1) return
    for (const item of windowedItems) {
      const node = cardNodesRef.current.get(item.key)
      if (!node) continue
      const h = node.offsetHeight
      if (h > 0) {
        measuredHeightsRef.current.set(item.key, h)
      }
    }
  }, [windowedItems, colCount, expandedDescs, expandedTags, expandedTopics])

  const toggleSet = useCallback(
    (setter: React.Dispatch<React.SetStateAction<Set<string>>>) => (key: string) => {
      setter((prev) => {
        const next = new Set(prev)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
    },
    [],
  )

  if (loading && totalInScope === 0) {
    return (
      <div className="grid-scroll" ref={scrollRef}>
        <div className="masonry-board">
          {[0, 1, 2].map((col) => (
            <div key={col} className="masonry-col">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="repo-card"
                  style={{ height: 170 + ((col + idx) % 3) * 35, opacity: 0.65 }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="grid-scroll" ref={scrollRef}>
        <div style={{ textAlign: 'center', padding: '72px 20px', color: 'var(--ink-secondary)' }}>
          <p style={{ margin: 0, fontSize: 14 }}>{emptyTitle}</p>
          {emptyActionLabel && onEmptyAction && (
            <div style={{ marginTop: 12 }}>
              <button type="button" className="btn" onClick={onEmptyAction}>
                {emptyActionLabel}
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="grid-scroll" ref={scrollRef}>
      <div className="masonry-board" data-cols={colCount}>
        {columns.map((colItems, colIdx) => (
          <div key={colIdx} className="masonry-col" data-col={colIdx}>
            {colItems.map((item) => (
              <RepoCard
                key={item.key}
                item={item}
                isSelected={selectedKey === item.key}
                selectedTagsLower={selectedTagsLower}
                tagSuggestions={tagSuggestions}
                descExpanded={expandedDescs.has(item.key)}
                tagsExpanded={expandedTags.has(item.key)}
                topicsExpanded={expandedTopics.has(item.key)}
                onToggleDesc={toggleSet(setExpandedDescs)}
                onToggleTagsExp={toggleSet(setExpandedTags)}
                onToggleTopicsExp={toggleSet(setExpandedTopics)}
                onToggleFilterTag={onToggleFilterTag}
                onAddTag={onAddTag}
                onRemoveTag={onRemoveTag}
                onOpenDetails={onOpenDetails}
                measureRef={(el) => {
                  if (el) cardNodesRef.current.set(item.key, el)
                  else cardNodesRef.current.delete(item.key)
                }}
              />
            ))}
          </div>
        ))}
      </div>

      <div ref={sentinelRef} style={{ padding: '20px 0 6px', textAlign: 'center' }}>
        {visibleLimit < items.length && (
          <button
            type="button"
            className="btn sm"
            onClick={() => setVisibleLimit((prev) => Math.min(items.length, prev + CLIENT_WINDOW_STEP))}
          >
            Show {Math.min(CLIENT_WINDOW_STEP, items.length - visibleLimit)} more ({items.length - visibleLimit} remaining in memory)
          </button>
        )}
      </div>
    </div>
  )
}
