import { useState } from 'react'
import { effectiveStatus } from '@/lib/filter-repos'
import { languageDotColor } from '@/lib/language-colors'
import { compactNumber, type ModalTab, type WorkbenchCardItem } from '@/lib/types'

interface RepoCardProps {
  item: WorkbenchCardItem
  isSelected?: boolean
  selectedTagsLower: Set<string>
  tagSuggestions: string[]
  descExpanded: boolean
  tagsExpanded: boolean
  topicsExpanded: boolean
  onToggleDesc: (key: string) => void
  onToggleTagsExp: (key: string) => void
  onToggleTopicsExp: (key: string) => void
  onToggleFilterTag: (tag: string) => void
  onAddTag: (item: WorkbenchCardItem, tag: string) => Promise<void>
  onRemoveTag: (item: WorkbenchCardItem, tag: string) => Promise<void>
  onOpenDetails: (item: WorkbenchCardItem, preferredTab?: ModalTab) => void
  measureRef?: (el: HTMLElement | null) => void
}

function statusPillInfo(item: WorkbenchCardItem): { cls: string; dot: string; label: string } | null {
  const st = effectiveStatus(item)
  if (st === 'upgrade_available') {
    return { cls: 'ready', dot: 'ready', label: 'Upgrade ready' }
  }
  if (st === 'cooldown') {
    const age = item.evaluation?.latest?.age_days
    const cd = item.evaluation?.cooldown_days ?? 7
    const label = age !== null && age !== undefined ? `Cooldown ${Math.floor(age)}/${cd}d` : `Cooldown <${cd}d`
    return { cls: 'cooldown', dot: 'cooldown', label }
  }
  if (st === 'latest_tag_risk') {
    return { cls: 'risk', dot: 'risk', label: 'Unpinned tag' }
  }
  if (item.fetchError) {
    return { cls: 'error', dot: 'risk', label: 'Fetch error' }
  }
  return null
}

function versionPillInfo(item: WorkbenchCardItem): { cls: string; text: string } | null {
  const st = effectiveStatus(item)
  const cur = item.currentlyUsedVersion
  const safeTag = item.evaluation?.safe?.tag
  const latestTag = item.evaluation?.latest?.tag || item.latestVersion

  if (st === 'upgrade_available' && cur && (safeTag || latestTag)) {
    return { cls: 'ready', text: `${cur}→${safeTag || latestTag}` }
  }
  if (st === 'cooldown' && cur && latestTag) {
    return { cls: 'cooldown', text: `${cur}·${latestTag}` }
  }
  if (st === 'latest_tag_risk' && cur) {
    return { cls: 'risk', text: safeTag ? `${cur}→${safeTag}` : cur }
  }
  if (cur) return { cls: '', text: cur }
  if (safeTag || latestTag) return { cls: '', text: safeTag || latestTag || '' }
  return null
}

export function RepoCard({
  item,
  isSelected = false,
  selectedTagsLower,
  tagSuggestions,
  descExpanded,
  tagsExpanded,
  topicsExpanded,
  onToggleDesc,
  onToggleTagsExp,
  onToggleTopicsExp,
  onToggleFilterTag,
  onAddTag,
  onRemoveTag,
  onOpenDetails,
  measureRef,
}: RepoCardProps) {
  const [addingTag, setAddingTag] = useState(false)
  const [draftTag, setDraftTag] = useState('')
  const [tagBusy, setTagBusy] = useState(false)
  const [tagErr, setTagErr] = useState<string | null>(null)

  const desc = item.description || ''
  const descIsLong = desc.length > 340

  const orderedCustom = [
    ...item.customTags.filter((t) => selectedTagsLower.has(t.toLowerCase())),
    ...item.customTags.filter((t) => !selectedTagsLower.has(t.toLowerCase())),
  ]
  const activeCustomCount = orderedCustom.filter((t) => selectedTagsLower.has(t.toLowerCase())).length
  const shownCustom = tagsExpanded ? orderedCustom : orderedCustom.slice(0, Math.max(8, activeCustomCount))
  const hiddenCustom = Math.max(0, orderedCustom.length - shownCustom.length)

  const customLower = new Set(item.customTags.map((t) => t.toLowerCase()))
  const cleanTopics = item.topics.filter((t) => !customLower.has(t.toLowerCase()))
  const orderedTopics = [
    ...cleanTopics.filter((t) => selectedTagsLower.has(t.toLowerCase())),
    ...cleanTopics.filter((t) => !selectedTagsLower.has(t.toLowerCase())),
  ]
  const activeTopicsCount = orderedTopics.filter((t) => selectedTagsLower.has(t.toLowerCase())).length
  const shownTopics = topicsExpanded ? orderedTopics : orderedTopics.slice(0, Math.max(4, activeTopicsCount))
  const hiddenTopics = Math.max(0, orderedTopics.length - shownTopics.length)

  const statusPill = statusPillInfo(item)
  const verPill = versionPillInfo(item)
  const hasMetaBadges = Boolean(statusPill || item.source || item.archived || !item.isFollowed)

  async function commitInlineTag() {
    const trimmed = draftTag.trim()
    if (!trimmed) {
      setAddingTag(false)
      setTagErr(null)
      return
    }
    setTagBusy(true)
    setTagErr(null)
    try {
      await onAddTag(item, trimmed)
      setDraftTag('')
      setAddingTag(false)
    } catch (err) {
      setTagErr(err instanceof Error ? err.message : 'Failed to add tag')
    } finally {
      setTagBusy(false)
    }
  }

  async function handleRemoveTag(tag: string) {
    setTagBusy(true)
    setTagErr(null)
    try {
      await onRemoveTag(item, tag)
    } catch (err) {
      setTagErr(err instanceof Error ? err.message : `Failed to remove "${tag}"`)
    } finally {
      setTagBusy(false)
    }
  }

  return (
    <article
      ref={measureRef}
      className={`repo-card ${isSelected ? 'is-selected' : ''}`}
      data-repo-card={item.key}
    >
      <div className="card-body">
        <div className="card-top">
          <div className="card-title-wrap">
            <a
              className="card-title"
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="card-owner">{item.owner}/</span>
              {item.name}
            </a>
          </div>
          {item.dateLabel && <span className="card-date">{item.dateLabel}</span>}
        </div>

        {hasMetaBadges && (
          <div className="card-meta-badges">
            {statusPill && (
              <button
                type="button"
                className={`status-pill clickable ${statusPill.cls}`}
                title={item.fetchError || 'Open Releases & Cooldown'}
                onClick={() => onOpenDetails(item, 'releases')}
              >
                <span className={`dot ${statusPill.dot}`} />
                {statusPill.label}
              </button>
            )}
            {item.source && <span className="source-pill">{item.source}</span>}
            {item.archived && <span className="source-pill">archived</span>}
            {!item.isFollowed && <span className="source-pill">unstarred</span>}
          </div>
        )}

        {desc ? (
          <>
            <p className={`card-desc ${descIsLong && !descExpanded ? 'clamped' : ''}`}>
              {desc}
            </p>
            {descIsLong && (
              <button
                type="button"
                className="desc-toggle-btn"
                onClick={() => onToggleDesc(item.key)}
              >
                {descExpanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </>
        ) : item.fetchError ? (
          <p className="card-desc" style={{ color: 'var(--status-risk)' }}>
            {item.fetchError}
          </p>
        ) : null}

        <div className="card-tags">
          {shownCustom.map((tag) => {
            const matched = selectedTagsLower.has(tag.toLowerCase())
            return (
              <span key={tag} className={`ctag ${matched ? 'active-match' : ''}`}>
                <button
                  type="button"
                  className="ctag-btn"
                  onClick={() => onToggleFilterTag(tag)}
                  title={`Filter by ${tag}`}
                >
                  {tag}
                </button>
                <button
                  type="button"
                  className="ctag-x"
                  disabled={tagBusy}
                  aria-label={`Remove ${tag}`}
                  onClick={() => { void handleRemoveTag(tag) }}
                >
                  ×
                </button>
              </span>
            )
          })}

          {hiddenCustom > 0 && (
            <button type="button" className="more-pill" onClick={() => onToggleTagsExp(item.key)}>
              +{hiddenCustom} tags
            </button>
          )}
          {tagsExpanded && orderedCustom.length > 8 && (
            <button type="button" className="more-pill" onClick={() => onToggleTagsExp(item.key)}>
              Fewer tags
            </button>
          )}

          {shownTopics.map((topic) => {
            const matched = selectedTagsLower.has(topic.toLowerCase())
            return (
              <button
                key={topic}
                type="button"
                className={`gtopic ${matched ? 'active-match' : ''}`}
                onClick={() => onToggleFilterTag(topic)}
                title={`Filter by topic ${topic}`}
              >
                {topic}
              </button>
            )
          })}

          {hiddenTopics > 0 && (
            <button type="button" className="more-pill" onClick={() => onToggleTopicsExp(item.key)}>
              +{hiddenTopics}
            </button>
          )}
          {topicsExpanded && orderedTopics.length > 4 && (
            <button type="button" className="more-pill" onClick={() => onToggleTopicsExp(item.key)}>
              Fewer
            </button>
          )}

          {addingTag ? (
            <form
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              onSubmit={(e) => {
                e.preventDefault()
                void commitInlineTag()
              }}
            >
              <input
                className="input sm"
                style={{ width: 112, height: 24, padding: '0 8px', fontSize: 11.5 }}
                list={`card-tags-${item.key}`}
                value={draftTag}
                onChange={(e) => setDraftTag(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setAddingTag(false)
                    setDraftTag('')
                    setTagErr(null)
                  }
                }}
                onBlur={() => {
                  if (!draftTag.trim()) setAddingTag(false)
                }}
                placeholder="Add tag..."
                aria-label={`Add tag to ${item.fullName}`}
                autoFocus
                disabled={tagBusy}
              />
              <datalist id={`card-tags-${item.key}`}>
                {tagSuggestions.filter((t) => !customLower.has(t.toLowerCase())).slice(0, 25).map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </form>
          ) : (
            <button
              type="button"
              className="inline-add-btn"
              onClick={() => { setAddingTag(true); setTagErr(null) }}
              title="Add custom tag"
              aria-label={`Add custom tag to ${item.fullName}`}
            >
              +
            </button>
          )}
        </div>

        {tagErr && (
          <div style={{ fontSize: 11.5, color: 'var(--status-risk)' }} role="alert">
            {tagErr}
          </div>
        )}
      </div>

      <div className="card-footer">
        <div className="footer-left">
          {item.stargazersCount !== null && (
            <span className="metric" title="Stars">★ {compactNumber(item.stargazersCount)}</span>
          )}
          {item.forksCount !== null && (
            <span className="metric" title="Forks">⑂ {compactNumber(item.forksCount)}</span>
          )}
          {verPill && (
            <button
              type="button"
              className={`ver-pill clickable ${verPill.cls}`}
              title={`Open releases: ${verPill.text}`}
              onClick={() => onOpenDetails(item, 'releases')}
            >
              {verPill.text}
            </button>
          )}
        </div>
        <div className="footer-right">
          {item.language && (
            <span className="lang-pill">
              <span className="lang-dot" style={{ backgroundColor: languageDotColor(item.language) }} />
              {item.language}
            </span>
          )}
          <button type="button" className="details-btn" onClick={() => onOpenDetails(item)}>
            Details
          </button>
        </div>
      </div>
    </article>
  )
}
