import { useEffect, useMemo, useRef, useState } from 'react'
import { StickyNote } from 'lucide-react'
import { effectiveStatus } from '@/lib/filter-repos'
import { languageDotColor } from '@/lib/language-colors'
import {
  compactNumber,
  type ModalTab,
  type ReleaseEvaluation,
  type WorkbenchCardItem,
} from '@/lib/types'
import { RepoDetailPane } from './RepoDetailPane'

const LIST_WINDOW_STEP = 80

interface CompactSplitViewProps {
  items: WorkbenchCardItem[]
  totalInScope: number
  loading: boolean
  isDockedSplit: boolean
  selectedItem: WorkbenchCardItem | null
  activeTab: ModalTab
  emptyTitle: string
  emptyActionLabel?: string
  onEmptyAction?: () => void
  tagSuggestions: string[]
  onSelectItem: (item: WorkbenchCardItem) => void
  onTabChange: (tab: ModalTab) => void
  onToggleFilterTag: (tag: string) => void
  onAddTag: (item: WorkbenchCardItem, tag: string) => Promise<void>
  onRemoveTag: (item: WorkbenchCardItem, tag: string) => Promise<void>
  onSaveNotes: (item: WorkbenchCardItem, notes: string) => Promise<void>
  onUpdateStarVersion: (repoId: number, version: string | null) => Promise<void>
  onUpdateTrackedMeta: (
    trackedId: number,
    patch: { currently_used_version?: string | null; source?: string | null },
  ) => Promise<void>
  onRequestDeleteTracked: (item: WorkbenchCardItem) => void
  onEvaluationUpdated: (item: WorkbenchCardItem, evaluation: ReleaseEvaluation) => void
}

function compactStatusBadge(item: WorkbenchCardItem): { cls: string; dot: string; label: string } | null {
  const st = effectiveStatus(item)
  if (st === 'upgrade_available') return { cls: 'ready', dot: 'ready', label: 'Upgrade ready' }
  if (st === 'cooldown') {
    const age = item.evaluation?.latest?.age_days
    const cd = item.evaluation?.cooldown_days ?? 7
    return {
      cls: 'cooldown',
      dot: 'cooldown',
      label: age !== null && age !== undefined ? `Cooldown ${Math.floor(age)}/${cd}d` : `Cooldown <${cd}d`,
    }
  }
  if (st === 'latest_tag_risk') return { cls: 'risk', dot: 'risk', label: 'Unpinned' }
  if (item.fetchError) return { cls: 'error', dot: 'risk', label: 'Fetch error' }
  return null
}

/**
 * Astral-inspired master-detail layout for Compact view.
 * Desktop (>= 860px): [Filter Sidebar] | [Scrollable Compact Repo List] | [Docked Right Detail Pane].
 * Narrow (< 860px): full-width compact list opening the right-side fan-out drawer on selection.
 */
export function CompactSplitView({
  items,
  totalInScope,
  loading,
  isDockedSplit,
  selectedItem,
  activeTab,
  emptyTitle,
  emptyActionLabel,
  onEmptyAction,
  tagSuggestions,
  onSelectItem,
  onTabChange,
  onToggleFilterTag,
  onAddTag,
  onRemoveTag,
  onSaveNotes,
  onUpdateStarVersion,
  onUpdateTrackedMeta,
  onRequestDeleteTracked,
  onEvaluationUpdated,
}: CompactSplitViewProps) {
  const listRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const [visibleLimit, setVisibleLimit] = useState(LIST_WINDOW_STEP)

  const orderSig = useMemo(() => items.map((i) => i.key).join(','), [items])

  useEffect(() => {
    setVisibleLimit(LIST_WINDOW_STEP)
  }, [orderSig])

  useEffect(() => {
    const node = sentinelRef.current
    if (!node || visibleLimit >= items.length || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(items.length, prev + LIST_WINDOW_STEP))
        }
      },
      { root: listRef.current, rootMargin: '360px' },
    )
    io.observe(node)
    return () => io.disconnect()
  }, [items.length, visibleLimit])

  // Ensure the active item is always within the rendered window when stepping with keyboard.
  const selectedIndex = useMemo(
    () => (selectedItem ? items.findIndex((i) => i.key === selectedItem.key) : -1),
    [items, selectedItem],
  )

  useEffect(() => {
    if (selectedIndex >= visibleLimit) {
      setVisibleLimit(Math.min(items.length, selectedIndex + LIST_WINDOW_STEP))
    }
  }, [selectedIndex, visibleLimit, items.length])

  useEffect(() => {
    if (!selectedItem || !listRef.current) return
    const row = listRef.current.querySelector<HTMLElement>(`[data-astral-row="${CSS.escape(selectedItem.key)}"]`)
    if (row) {
      if (typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ block: 'nearest' })
      }
      // Keep keyboard focus aligned with selection when stepping rows with ArrowUp/ArrowDown.
      if (document.activeElement?.hasAttribute('data-astral-row') && document.activeElement !== row) {
        row.focus({ preventScroll: true })
      }
    }
  }, [selectedItem?.key]) // eslint-disable-line react-hooks/exhaustive-deps

  const windowedItems = useMemo(() => items.slice(0, visibleLimit), [items, visibleLimit])

  if (loading && totalInScope === 0) {
    return (
      <div className="astral-split">
        <div className={`astral-list-pane ${isDockedSplit ? '' : 'full-width'}`}>
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="astral-row" style={{ height: 92, opacity: 0.55 }} />
          ))}
        </div>
        {isDockedSplit && (
          <div className="astral-detail-pane" style={{ padding: 24, color: 'var(--ink-muted)' }}>
            Loading repository details...
          </div>
        )}
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="grid-scroll">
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
    <div className="astral-split">
      <div
        ref={listRef}
        className={`astral-list-pane ${isDockedSplit ? '' : 'full-width'}`}
        role="listbox"
        aria-label="Repositories"
      >
        {windowedItems.map((item) => {
          const isActive = selectedItem?.key === item.key
          const badge = compactStatusBadge(item)
          const hasNotes = Boolean((item.notes ?? '').trim())
          return (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={isActive}
              data-astral-row={item.key}
              className={`astral-row ${isActive ? 'is-active' : ''}`}
              onClick={() => onSelectItem(item)}
            >
              <div className="astral-row-top">
                <span className="astral-row-title">
                  <span className="astral-row-owner">{item.owner}/</span>
                  <span className="astral-row-name">{item.name}</span>
                </span>
                <span className="astral-row-stars">
                  {item.stargazersCount !== null ? `★ ${compactNumber(item.stargazersCount)}` : item.dateLabel}
                </span>
              </div>

              {item.description && <p className="astral-row-desc">{item.description}</p>}

              <div className="astral-row-meta">
                <div className="astral-row-tags">
                  {badge && (
                    <span className={`status-pill ${badge.cls}`} style={{ padding: '0px 7px', fontSize: 11 }}>
                      <span className={`dot ${badge.dot}`} />
                      {badge.label}
                    </span>
                  )}
                  {!badge && item.currentlyUsedVersion && (
                    <span className="ver-pill" style={{ fontSize: 10.5, padding: '0 6px' }}>
                      {item.currentlyUsedVersion}
                    </span>
                  )}
                  {item.customTags.slice(0, 3).map((tag) => (
                    <span key={tag} className="astral-tag-mini">{tag}</span>
                  ))}
                  {item.customTags.length > 3 && (
                    <span className="denom" style={{ fontSize: 11 }}>+{item.customTags.length - 3}</span>
                  )}
                </div>

                <div className="astral-row-right">
                  {hasNotes && (
                    <span
                      style={{ display: 'inline-flex', color: 'var(--accent)' }}
                      title="Has private notes"
                      aria-label="Has private notes"
                    >
                      <StickyNote size={12} />
                    </span>
                  )}
                  {item.language && (
                    <span className="lang-pill" style={{ fontSize: 11 }}>
                      <span className="lang-dot" style={{ backgroundColor: languageDotColor(item.language) }} />
                      {item.language}
                    </span>
                  )}
                </div>
              </div>
            </button>
          )
        })}

        <div ref={sentinelRef} style={{ padding: '14px 12px', textAlign: 'center' }}>
          {visibleLimit < items.length && (
            <button
              type="button"
              className="btn sm"
              onClick={() => setVisibleLimit((prev) => Math.min(items.length, prev + LIST_WINDOW_STEP))}
            >
              Show {Math.min(LIST_WINDOW_STEP, items.length - visibleLimit)} more ({items.length - visibleLimit} remaining)
            </button>
          )}
        </div>
      </div>

      {isDockedSplit && (
        <section className="astral-detail-pane" aria-label="Selected repository details">
          {selectedItem ? (
            <RepoDetailPane
              item={selectedItem}
              variant="docked"
              activeTab={activeTab}
              tagSuggestions={tagSuggestions}
              positionLabel={selectedIndex >= 0 ? `${selectedIndex + 1} / ${items.length}` : undefined}
              hasPrev={selectedIndex > 0}
              hasNext={selectedIndex >= 0 && selectedIndex < items.length - 1}
              onSelectPrev={selectedIndex > 0 ? () => onSelectItem(items[selectedIndex - 1]) : undefined}
              onSelectNext={
                selectedIndex >= 0 && selectedIndex < items.length - 1
                  ? () => onSelectItem(items[selectedIndex + 1])
                  : undefined
              }
              onTabChange={onTabChange}
              onToggleFilterTag={onToggleFilterTag}
              onAddTag={onAddTag}
              onRemoveTag={onRemoveTag}
              onSaveNotes={onSaveNotes}
              onUpdateStarVersion={onUpdateStarVersion}
              onUpdateTrackedMeta={onUpdateTrackedMeta}
              onRequestDeleteTracked={onRequestDeleteTracked}
              onEvaluationUpdated={onEvaluationUpdated}
            />
          ) : (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--ink-muted)', margin: 'auto' }}>
              Select a repository from the list to inspect its README, releases, and notes.
            </div>
          )}
        </section>
      )}
    </div>
  )
}
