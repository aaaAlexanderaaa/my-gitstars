import { useState } from 'react'
import { ArrowRight, Search, X } from 'lucide-react'
import { validateFilterExpression } from '@/lib/filter-expression'
import { languageDotColor } from '@/lib/language-colors'
import type { FacetBuckets } from '@/lib/filter-repos'

interface FilterSidebarProps {
  open: boolean
  onCloseMobile: () => void
  facets: FacetBuckets
  selectedTags: string[]
  advancedExpressions: Array<{ id: string; raw: string }>
  hasActiveFilters: boolean
  showManageCustomTags: boolean
  onToggleTag: (tag: string) => void
  onAddExpression: (raw: string) => void
  onRemoveExpression: (id: string) => void
  onClearAll: () => void
  onOpenManageTags: () => void
}

type CategoryKey = 'custom' | 'lang' | 'topic'

export function FilterSidebar({
  open,
  onCloseMobile,
  facets,
  selectedTags,
  advancedExpressions,
  hasActiveFilters,
  showManageCustomTags,
  onToggleTag,
  onAddExpression,
  onRemoveExpression,
  onClearAll,
  onOpenManageTags,
}: FilterSidebarProps) {
  const [exprInput, setExprInput] = useState('')
  const [exprError, setExprError] = useState<string | null>(null)
  const [tagSearch, setTagSearch] = useState('')
  const [collapsed, setCollapsed] = useState<Record<CategoryKey, boolean>>({
    custom: false,
    lang: false,
    topic: true,
  })
  const [expanded, setExpanded] = useState<Record<CategoryKey, boolean>>({
    custom: false,
    lang: false,
    topic: false,
  })

  const selectedLower = new Set(selectedTags.map((t) => t.toLowerCase()))
  const q = tagSearch.trim().toLowerCase()

  function handleExprSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = exprInput.trim()
    if (!trimmed) return
    const err = validateFilterExpression(trimmed)
    if (err) {
      setExprError(err)
      return
    }
    setExprError(null)
    onAddExpression(trimmed)
    setExprInput('')
  }

  function renderCategory(
    key: CategoryKey,
    label: string,
    items: Array<[string, number]>,
    defaultLimit: number,
  ) {
    const filtered = q ? items.filter(([name]) => name.toLowerCase().includes(q)) : items
    if (q && filtered.length === 0) return null
    if (!q && items.length === 0) return null

    const pinned = filtered.filter(([name]) => selectedLower.has(name.toLowerCase()))
    const rest = filtered.filter(([name]) => !selectedLower.has(name.toLowerCase()))
    const ordered = [...pinned, ...rest]
    const showAll = expanded[key] || q.length > 0
    const visible = showAll
      ? ordered.slice(0, 60)
      : ordered.slice(0, Math.max(defaultLimit, pinned.length))
    const isClosed = q ? false : collapsed[key]

    return (
      <div key={key}>
        <div className="cat-header">
          <button
            type="button"
            className="cat-toggle"
            aria-expanded={!isClosed}
            onClick={() => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))}
          >
            <span aria-hidden="true">{isClosed ? '▸' : '▾'}</span>
            <span>{label}</span>
            <span className="cat-badge">{q ? `${filtered.length}/${items.length}` : items.length}</span>
          </button>
        </div>

        {!isClosed && (
          <div className="facet-list">
            {visible.map(([name, count]) => {
              const active = selectedLower.has(name.toLowerCase())
              return (
                <button
                  key={name}
                  type="button"
                  className="facet-row"
                  aria-pressed={active}
                  onClick={() => onToggleTag(name)}
                >
                  <span className="facet-name">
                    {key === 'lang' && (
                      <span
                        className="lang-dot"
                        style={{ backgroundColor: languageDotColor(name) }}
                        aria-hidden="true"
                      />
                    )}
                    {name}
                  </span>
                  <span className="facet-count">{count}</span>
                </button>
              )
            })}

            {ordered.length > visible.length && (
              <button
                type="button"
                className="more-btn"
                onClick={() => setExpanded((prev) => ({ ...prev, [key]: true }))}
              >
                Show all {ordered.length}…
              </button>
            )}
            {expanded[key] && !q && ordered.length > defaultLimit && (
              <button
                type="button"
                className="more-btn"
                onClick={() => setExpanded((prev) => ({ ...prev, [key]: false }))}
              >
                Show top {defaultLimit}
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  const totalTagsCount = facets.customTags.length + facets.languages.length + facets.topics.length

  return (
    <>
      {open && <div className="scrim" onClick={onCloseMobile} />}
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Filters">
        <div className="sidebar-top">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Filters</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {hasActiveFilters && (
                <button type="button" className="link-btn" onClick={onClearAll}>
                  Clear all
                </button>
              )}
              {open && (
                <button
                  type="button"
                  className="btn ghost icon-only"
                  style={{ width: 26, height: 26 }}
                  onClick={onCloseMobile}
                  aria-label="Close filters"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleExprSubmit}>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input sm mono"
                value={exprInput}
                onChange={(e) => {
                  setExprInput(e.target.value)
                  if (exprError) setExprError(null)
                }}
                placeholder="(react OR vue) NOT old"
                aria-label="Boolean filter expression"
              />
              <button
                type="submit"
                className="btn sm icon-only"
                style={{ width: 30, height: 30, flexShrink: 0 }}
                aria-label="Apply expression"
              >
                <ArrowRight size={13} />
              </button>
            </div>
            {exprError ? (
              <div style={{ marginTop: 4, fontSize: 11.5, color: 'var(--status-risk)' }} role="alert">
                {exprError}
              </div>
            ) : (
              <div style={{ marginTop: 4, fontSize: 11.5, color: 'var(--ink-muted)' }}>
                AND, OR, NOT and parentheses.
              </div>
            )}
          </form>

          {advancedExpressions.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {advancedExpressions.map((expr) => (
                <button
                  key={expr.id}
                  type="button"
                  className="active-chip mono"
                  onClick={() => onRemoveExpression(expr.id)}
                  title="Remove expression"
                >
                  {expr.raw} ×
                </button>
              ))}
            </div>
          )}

          <div style={{ position: 'relative' }}>
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
                display: 'inline-flex',
                pointerEvents: 'none',
              }}
            >
              <Search size={13} />
            </span>
            <input
              className="input sm"
              style={{ paddingLeft: 29 }}
              value={tagSearch}
              onChange={(e) => setTagSearch(e.target.value)}
              placeholder={`Search ${totalTagsCount} tags & topics...`}
              aria-label="Search tags and topics"
            />
          </div>

          {showManageCustomTags && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button type="button" className="link-btn" onClick={onOpenManageTags}>
                Manage custom tags ({facets.customTags.length})
              </button>
            </div>
          )}
        </div>

        <div className="sidebar-scroll">
          {renderCategory('custom', 'Custom tags', facets.customTags, 10)}
          {renderCategory('lang', 'Languages', facets.languages, 6)}
          {renderCategory('topic', 'Topics', facets.topics, 8)}
        </div>
      </aside>
    </>
  )
}
