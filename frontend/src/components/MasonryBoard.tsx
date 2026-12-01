import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  computeColumnCount,
  estimateCardHeight,
  packMasonryColumns,
} from '@/lib/masonry'
import { compactNumber, type ViewMode, type WorkbenchCardItem } from '@/lib/types'
import { effectiveStatus } from '@/lib/filter-repos'
import { RepoCard } from './RepoCard'

const CLIENT_WINDOW_STEP = 60

interface MasonryBoardProps {
  items: WorkbenchCardItem[]
  totalInScope: number
  view: ViewMode
  loading: boolean
  emptyTitle: string
  emptyActionLabel?: string
  onEmptyAction?: () => void
  selectedTags: string[]
  tagSuggestions: string[]
  onToggleFilterTag: (tag: string) => void
  onAddTag: (item: WorkbenchCardItem, tag: string) => Promise<void>
  onRemoveTag: (item: WorkbenchCardItem, tag: string) => Promise<void>
  onOpenDetails: (item: WorkbenchCardItem) => void
}

export function MasonryBoard({
  items,
  totalInScope,
  view,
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
  const [measureVersion, setMeasureVersion] = useState(0)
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
    void measureVersion
    const freshOrder = orderSig !== lastOrderSigRef.current || colCount !== lastColCountRef.current
    const canKeepInPlace = !freshOrder && stickyAssignRef.current.size >= windowedItems.length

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
      canKeepInPlace ? stickyAssignRef.current : null,
    )

    lastOrderSigRef.current = orderSig
    lastColCountRef.current = colCount
    stickyAssignRef.current = packed.assignment
    return packed
  }, [windowedItems, colCount, orderSig, measureVersion, expandedDescs, expandedTags, expandedTopics])

  // Record actual rendered card heights once per fresh list so column balance stays pixel-accurate.
  useLayoutEffect(() => {
    if (view !== 'cards' || colCount <= 1) return
    let changed = false
    for (const item of windowedItems) {
      const node = cardNodesRef.current.get(item.key)
      if (!node) continue
      const h = node.offsetHeight
      const prev = measuredHeightsRef.current.get(item.key)
      if (prev === undefined || Math.abs(prev - h) > 20) {
        measuredHeightsRef.current.set(item.key, h)
        if (prev === undefined) changed = true
      }
    }
    if (changed) {
      setMeasureVersion((v) => v + 1)
    }
  }, [windowedItems, view, colCount])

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
      {view === 'compact' ? (
        <div className="compact-table">
          {windowedItems.map((item) => {
            const st = effectiveStatus(item)
            return (
              <div key={item.key} className="compact-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <a
                      className="card-title"
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span className="card-owner">{item.owner}/</span>
                      {item.name}
                    </a>
                    {item.source && <span className="source-pill">{item.source}</span>}
                  </div>
                  {item.description && (
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--ink-secondary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.description}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {item.customTags.slice(0, 3).map((t) => (
                    <span key={t} className="ctag" style={{ padding: '0 7px' }}>{t}</span>
                  ))}
                  {item.customTags.length > 3 && (
                    <span className="more-pill">+{item.customTags.length - 3}</span>
                  )}
                </div>

                <div className="tabular" style={{ textAlign: 'right', fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {item.stargazersCount !== null ? `★ ${compactNumber(item.stargazersCount)}` : '—'}
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{item.language || '—'}</div>
                </div>

                <div style={{ textAlign: 'right' }}>
                  {st === 'upgrade_available' ? (
                    <span className="status-pill ready"><span className="dot ready" />Upgrade ready</span>
                  ) : st === 'cooldown' ? (
                    <span className="status-pill cooldown"><span className="dot cooldown" />Cooldown</span>
                  ) : st === 'latest_tag_risk' ? (
                    <span className="status-pill risk"><span className="dot risk" />Unpinned</span>
                  ) : item.currentlyUsedVersion ? (
                    <span className="ver-pill">{item.currentlyUsedVersion}</span>
                  ) : (
                    <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>—</span>
                  )}
                </div>

                <div style={{ textAlign: 'right' }}>
                  <button type="button" className="details-btn" onClick={() => onOpenDetails(item)}>
                    Details
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="masonry-board" data-cols={colCount}>
          {columns.map((colItems, colIdx) => (
            <div key={colIdx} className="masonry-col" data-col={colIdx}>
              {colItems.map((item) => (
                <RepoCard
                  key={item.key}
                  item={item}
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
      )}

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
