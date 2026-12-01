import { useState, type RefObject } from 'react'
import { Plus, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react'
import type { QuickFilterKey, SortKey, ViewMode, WorkspaceTab } from '@/lib/types'

interface WorkspaceToolbarProps {
  tab: WorkspaceTab
  searchInputRef: RefObject<HTMLInputElement>
  searchQuery: string
  onSearchChange: (q: string) => void
  sort: SortKey
  onSortChange: (sort: SortKey) => void
  view: ViewMode
  onViewChange: (view: ViewMode) => void
  quickFilters: QuickFilterKey[]
  onToggleQuickFilter: (key: QuickFilterKey) => void
  selectedTags: string[]
  onRemoveSelectedTag: (tag: string) => void
  onClearAllFilters: () => void
  visibleTotal: number
  scopeTotal: number
  tagSuggestions: string[]
  isBulkTagging: boolean
  onBulkTag: (action: 'add' | 'delete', tagText: string) => void
  isRefreshingTracked: boolean
  onOpenTrackDialog: () => void
  onRefreshTracked: () => void
  onOpenMobileFilters: () => void
}

const STAR_QUICK_PILLS: Array<{ key: QuickFilterKey; label: string; dot?: string }> = [
  { key: 'ready', label: 'Upgrade ready', dot: 'ready' },
  { key: 'cooldown', label: 'In 7d cooldown', dot: 'cooldown' },
  { key: 'risk', label: 'Unpinned tag', dot: 'risk' },
  { key: 'untagged', label: 'Untagged' },
  { key: 'archived', label: 'Archived' },
  { key: 'forks', label: 'Forks' },
  { key: 'unstarred', label: 'Unstarred' },
]

const TRACKING_QUICK_PILLS: Array<{ key: QuickFilterKey; label: string; dot?: string }> = [
  { key: 'ready', label: 'Upgrade ready', dot: 'ready' },
  { key: 'cooldown', label: 'In 7d cooldown', dot: 'cooldown' },
  { key: 'risk', label: 'Unpinned tag', dot: 'risk' },
  { key: 'untagged', label: 'Untagged' },
]

export function WorkspaceToolbar({
  tab,
  searchInputRef,
  searchQuery,
  onSearchChange,
  sort,
  onSortChange,
  view,
  onViewChange,
  quickFilters,
  onToggleQuickFilter,
  selectedTags,
  onRemoveSelectedTag,
  onClearAllFilters,
  visibleTotal,
  scopeTotal,
  tagSuggestions,
  isBulkTagging,
  onBulkTag,
  isRefreshingTracked,
  onOpenTrackDialog,
  onRefreshTracked,
  onOpenMobileFilters,
}: WorkspaceToolbarProps) {
  const [bulkInput, setBulkInput] = useState('')
  const pills = tab === 'tracking' ? TRACKING_QUICK_PILLS : STAR_QUICK_PILLS
  const scopeWord = tab === 'tracking' ? 'tracked' : 'starred'

  return (
    <div className="toolbar">
      <div className="toolbar-row-1">
        <button
          type="button"
          className="btn sm mobile-filter-btn"
          onClick={onOpenMobileFilters}
        >
          <SlidersHorizontal size={13} />
          Filters
        </button>

        <div className="search-box">
          <span className="search-icon" aria-hidden="true">
            <Search size={14} />
          </span>
          <input
            ref={searchInputRef}
            className="input"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search name, description or notes..."
            aria-label="Search repositories"
          />
          <span className="kbd-hint" aria-hidden="true">/</span>
        </div>

        <select
          className="select-pill"
          value={sort}
          onChange={(e) => onSortChange(e.target.value as SortKey)}
          aria-label="Sort repositories"
        >
          <option value="starredAt-desc">{tab === 'tracking' ? 'Recently updated' : 'Recently starred'}</option>
          <option value="status-asc">Release priority</option>
          <option value="stargazersCount-desc">Most stars</option>
          <option value="pushedAt-desc">Recently pushed</option>
          <option value="forksCount-desc">Most forks</option>
          <option value="name-asc">Name A–Z</option>
        </select>

        {tab === 'stars' ? (
          <div className="bulk-group">
            <input
              className="input bulk-input"
              list="bulk-tag-suggestions"
              value={bulkInput}
              onChange={(e) => setBulkInput(e.target.value)}
              disabled={isBulkTagging}
              placeholder={`Tag ${visibleTotal} shown...`}
              aria-label="Tag to apply to all shown repositories"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && bulkInput.trim() && !isBulkTagging && visibleTotal > 0) {
                  onBulkTag('add', bulkInput.trim())
                  setBulkInput('')
                }
              }}
            />
            <datalist id="bulk-tag-suggestions">
              {tagSuggestions.slice(0, 40).map((tag) => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
            <button
              type="button"
              className="btn primary"
              disabled={!bulkInput.trim() || isBulkTagging || visibleTotal === 0}
              onClick={() => {
                onBulkTag('add', bulkInput.trim())
                setBulkInput('')
              }}
            >
              <Plus size={13} />
              Add to all
            </button>
            <button
              type="button"
              className="btn"
              disabled={!bulkInput.trim() || isBulkTagging || visibleTotal === 0}
              onClick={() => {
                onBulkTag('delete', bulkInput.trim())
                setBulkInput('')
              }}
              title="Remove this tag from every shown repository"
            >
              <X size={13} />
              Remove
            </button>
          </div>
        ) : (
          <div className="bulk-group">
            <button type="button" className="btn primary" onClick={onOpenTrackDialog}>
              <Plus size={13} />
              Track repo
            </button>
            <button
              type="button"
              className="btn"
              disabled={isRefreshingTracked || scopeTotal === 0}
              onClick={onRefreshTracked}
            >
              <RefreshCw size={13} className={isRefreshingTracked ? 'animate-spin' : ''} />
              {isRefreshingTracked ? 'Refreshing...' : 'Refresh releases'}
            </button>
          </div>
        )}
      </div>

      <div className="toolbar-row-2">
        <div className="quick-pills">
          {pills.map((pill) => {
            const active = quickFilters.includes(pill.key)
            return (
              <button
                key={pill.key}
                type="button"
                className="qpill"
                aria-pressed={active}
                onClick={() => onToggleQuickFilter(pill.key)}
              >
                {pill.dot && <span className={`dot ${pill.dot}`} />}
                {pill.label}
              </button>
            )
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
          <span className="denom">
            <strong>{visibleTotal}</strong> of <strong>{scopeTotal}</strong> {scopeWord}
          </span>
          <div className="segmented neutral" role="group" aria-label="View mode">
            <button
              type="button"
              className="seg-btn xs"
              aria-pressed={view === 'cards'}
              onClick={() => onViewChange('cards')}
            >
              Cards
            </button>
            <button
              type="button"
              className="seg-btn xs"
              aria-pressed={view === 'compact'}
              onClick={() => onViewChange('compact')}
            >
              Compact
            </button>
          </div>
        </div>
      </div>

      {selectedTags.length > 0 && (
        <div className="active-strip">
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Active tags:</span>
          {selectedTags.slice(0, 6).map((tag) => (
            <button
              key={tag}
              type="button"
              className="active-chip"
              onClick={() => onRemoveSelectedTag(tag)}
            >
              {tag} ×
            </button>
          ))}
          {selectedTags.length > 6 && (
            <span className="denom">+{selectedTags.length - 6} more</span>
          )}
          <button type="button" className="link-btn" onClick={onClearAllFilters}>
            Clear all
          </button>
        </div>
      )}
    </div>
  )
}
