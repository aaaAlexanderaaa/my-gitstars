import { useEffect, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import * as Tabs from '@radix-ui/react-tabs'
import { ChevronLeft, ChevronRight, ExternalLink, RefreshCw, Trash2, X } from 'lucide-react'
import { apiGet, apiGetText, errorMessage } from '@/lib/api'
import { languageDotColor } from '@/lib/language-colors'
import {
  compactNumber,
  formatShortDate,
  type ModalTab,
  type Release,
  type ReleaseEvaluation,
  type WorkbenchCardItem,
} from '@/lib/types'
import { MarkdownView } from './MarkdownView'
import { ReleasesCooldownTab } from './ReleasesCooldownTab'

export interface RepoDetailPaneProps {
  item: WorkbenchCardItem
  variant: 'docked' | 'drawer'
  activeTab: ModalTab
  tagSuggestions: string[]
  positionLabel?: string
  hasPrev?: boolean
  hasNext?: boolean
  onSelectPrev?: () => void
  onSelectNext?: () => void
  onTabChange: (tab: ModalTab) => void
  onClose?: () => void
  onToggleFilterTag?: (tag: string) => void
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

export function RepoDetailPane({
  item,
  variant,
  activeTab,
  tagSuggestions,
  positionLabel,
  hasPrev = false,
  hasNext = false,
  onSelectPrev,
  onSelectNext,
  onTabChange,
  onClose,
  onToggleFilterTag,
  onAddTag,
  onRemoveTag,
  onSaveNotes,
  onUpdateStarVersion,
  onUpdateTrackedMeta,
  onRequestDeleteTracked,
  onEvaluationUpdated,
}: RepoDetailPaneProps) {
  const [releases, setReleases] = useState<Release[]>([])
  const [evaluation, setEvaluation] = useState<ReleaseEvaluation | null>(item.evaluation)
  const [releasesLoading, setReleasesLoading] = useState(false)
  const [releasesError, setReleasesError] = useState<string | null>(null)
  const [releasesLoadedKey, setReleasesLoadedKey] = useState<string | null>(null)

  const [readme, setReadme] = useState('')
  const [readmeLoading, setReadmeLoading] = useState(false)
  const [readmeError, setReadmeError] = useState<string | null>(null)
  const [readmeLoadedKey, setReadmeLoadedKey] = useState<string | null>(null)

  const [notesDraft, setNotesDraft] = useState(item.notes ?? '')
  const [notesSaving, setNotesSaving] = useState(false)
  const [notesSaved, setNotesSaved] = useState(false)
  const [notesError, setNotesError] = useState<string | null>(null)

  const [trackedVersionDraft, setTrackedVersionDraft] = useState(item.currentlyUsedVersion ?? '')
  const [trackedSourceDraft, setTrackedSourceDraft] = useState(item.source ?? '')
  const [versionSaving, setVersionSaving] = useState(false)

  const [newTag, setNewTag] = useState('')
  const [tagError, setTagError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const reqSeqRef = useRef(0)
  const readmeSeqRef = useRef(0)

  // Reset per-repo transient state when switching active repository.
  useEffect(() => {
    reqSeqRef.current++
    readmeSeqRef.current++
    setNotesDraft(item.notes ?? '')
    setNotesSaved(false)
    setNotesError(null)
    setTrackedVersionDraft(item.currentlyUsedVersion ?? '')
    setTrackedSourceDraft(item.source ?? '')
    setEvaluation(item.evaluation)
    setReleases([])
    setReleasesError(null)
    setReleasesLoadedKey(null)
    setReadme('')
    setReadmeError(null)
    setReadmeLoadedKey(null)
    setNewTag('')
    setTagError(null)
  }, [item.key]) // eslint-disable-line react-hooks/exhaustive-deps

  async function loadReleases(target: WorkbenchCardItem, forceRefresh = false) {
    const seq = ++reqSeqRef.current
    setReleasesLoading(true)
    setReleasesError(null)
    try {
      if (target.kind === 'stars') {
        const data = await apiGet<{
          releases: Release[]
          evaluation?: ReleaseEvaluation
        }>(`/api/releases/repo/${target.id}${forceRefresh ? '?refresh=true' : ''}`)
        if (seq !== reqSeqRef.current) return
        setReleases(data.releases || [])
        setReleasesLoadedKey(target.key)
        if (data.evaluation) {
          setEvaluation(data.evaluation)
          onEvaluationUpdated(target, data.evaluation)
        }
      } else {
        const data = await apiGet<{
          tracked: ReleaseEvaluation
          releases: Release[]
        }>(`/api/tracking/repos/${target.id}/releases${forceRefresh ? '?refresh=true' : ''}`)
        if (seq !== reqSeqRef.current) return
        setReleases(data.releases || [])
        setReleasesLoadedKey(target.key)
        if (data.tracked) {
          setEvaluation(data.tracked)
          onEvaluationUpdated(target, data.tracked)
        }
      }
    } catch (err) {
      if (seq !== reqSeqRef.current) return
      setReleasesError(errorMessage(err, 'Failed to load releases'))
    } finally {
      if (seq === reqSeqRef.current) setReleasesLoading(false)
    }
  }

  async function loadReadme(target: WorkbenchCardItem, forceRefresh = false) {
    const seq = ++readmeSeqRef.current
    setReadmeLoading(true)
    setReadmeError(null)
    try {
      const qs = forceRefresh ? '?refresh=true' : ''
      const text = await apiGetText(
        `/api/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.name)}/readme${qs}`,
      )
      if (seq !== readmeSeqRef.current) return
      setReadme(text)
      setReadmeLoadedKey(target.key)
    } catch (err) {
      if (seq !== readmeSeqRef.current) return
      setReadmeError(errorMessage(err, 'README unavailable'))
    } finally {
      if (seq === readmeSeqRef.current) setReadmeLoading(false)
    }
  }

  useEffect(() => {
    if (activeTab === 'releases' && releasesLoadedKey !== item.key && !releasesError) {
      void loadReleases(item, false)
    } else if (activeTab === 'readme' && readmeLoadedKey !== item.key && !readmeError) {
      void loadReadme(item, false)
    }
  }, [item.key, activeTab]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCopyChangelog() {
    const text = releases
      .slice(0, 10)
      .map(
        (r) =>
          `## ${r.tagName}${r.publishedAt ? ` (${formatShortDate(r.publishedAt)})` : ''}\n${r.body || '(No release notes)'}`,
      )
      .join('\n\n')
    try {
      await navigator.clipboard.writeText(text || `No releases cached for ${item.fullName}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard may be blocked on plain HTTP origins.
    }
  }

  async function handleSaveNotesClick() {
    setNotesSaving(true)
    setNotesError(null)
    try {
      await onSaveNotes(item, notesDraft)
      setNotesSaved(true)
      setTimeout(() => setNotesSaved(false), 2000)
    } catch (err) {
      setNotesError(errorMessage(err, 'Could not save notes'))
    } finally {
      setNotesSaving(false)
    }
  }

  async function handleSaveTrackedVersion(e: React.FormEvent) {
    e.preventDefault()
    if (item.kind !== 'tracking') return
    setVersionSaving(true)
    setReleasesError(null)
    try {
      await onUpdateTrackedMeta(item.id, {
        currently_used_version: trackedVersionDraft.trim() || null,
        source: trackedSourceDraft.trim() || null,
      })
      await loadReleases(item, false)
    } catch (err) {
      setReleasesError(errorMessage(err, 'Could not update tracked version'))
    } finally {
      setVersionSaving(false)
    }
  }

  async function handleRemoveModalTag(tag: string) {
    setTagError(null)
    try {
      await onRemoveTag(item, tag)
    } catch (err) {
      setTagError(errorMessage(err, `Failed to remove tag "${tag}"`))
    }
  }

  async function handleAddModalTag(rawTag: string) {
    const trimmed = rawTag.trim()
    if (!trimmed) return
    setTagError(null)
    try {
      await onAddTag(item, trimmed)
      setNewTag('')
    } catch (err) {
      setTagError(errorMessage(err, 'Failed to add tag'))
    }
  }

  const evalToUse = evaluation ?? item.evaluation ?? null
  const status = evalToUse?.upgrade_status ?? (item.updateAvailable ? 'upgrade_available' : 'unknown')
  const cdDays = evalToUse?.cooldown_days ?? 7
  const customLower = new Set(item.customTags.map((t) => t.toLowerCase()))
  const hasNotes = Boolean((item.notes ?? '').trim())

  const titleInner = (
    <>
      <a
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: 'inherit', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}
      >
        <span>
          <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>{item.owner}/</span>
          {item.name}
        </span>
        <ExternalLink size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
      </a>
      {status === 'upgrade_available' && (
        <span className="status-pill ready"><span className="dot ready" />Upgrade ready</span>
      )}
      {status === 'cooldown' && (
        <span className="status-pill cooldown">
          <span className="dot cooldown" />
          Cooldown{' '}
          {evalToUse?.latest?.age_days !== null && evalToUse?.latest?.age_days !== undefined
            ? `${Math.floor(evalToUse.latest.age_days)}/${cdDays}d`
            : `<${cdDays}d`}
        </span>
      )}
      {status === 'latest_tag_risk' && (
        <span className="status-pill risk"><span className="dot risk" />Unpinned tag</span>
      )}
      {item.source && <span className="source-pill">{item.source}</span>}
    </>
  )

  const descText = item.description || 'Repository README, release cooldown evaluation, and private notes.'

  return (
    <div className="detail-pane-root">
      <div className="modal-head">
        <div className="modal-title-row">
          {variant === 'drawer' ? (
            <Dialog.Title className="modal-title">{titleInner}</Dialog.Title>
          ) : (
            <h2 className="modal-title">{titleInner}</h2>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {(onSelectPrev || onSelectNext) && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginRight: 4 }}>
                {positionLabel && (
                  <span className="denom" style={{ marginRight: 4 }}>{positionLabel}</span>
                )}
                <button
                  type="button"
                  className="btn ghost icon-only"
                  style={{ width: 28, height: 28 }}
                  disabled={!hasPrev}
                  onClick={onSelectPrev}
                  title="Previous repository"
                  aria-label="Previous repository"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="btn ghost icon-only"
                  style={{ width: 28, height: 28 }}
                  disabled={!hasNext}
                  onClick={onSelectNext}
                  title="Next repository"
                  aria-label="Next repository"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            )}

            {item.kind === 'tracking' && (
              <button
                type="button"
                className="btn sm danger-ghost"
                onClick={() => onRequestDeleteTracked(item)}
              >
                <Trash2 size={13} />
                Untrack
              </button>
            )}

            {variant === 'drawer' && (
              <Dialog.Close asChild>
                <button type="button" className="btn ghost icon-only" aria-label="Close details" onClick={onClose}>
                  <X size={16} />
                </button>
              </Dialog.Close>
            )}
          </div>
        </div>

        {variant === 'drawer' ? (
          <Dialog.Description style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
            {descText}
          </Dialog.Description>
        ) : (
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
            {descText}
          </p>
        )}

        <div className="detail-meta-bar">
          {item.stargazersCount !== null && (
            <span className="metric">★ {compactNumber(item.stargazersCount)}</span>
          )}
          {item.forksCount !== null && (
            <span className="metric">⑂ {compactNumber(item.forksCount)}</span>
          )}
          {item.language && (
            <span className="lang-pill">
              <span className="lang-dot" style={{ backgroundColor: languageDotColor(item.language) }} />
              {item.language}
            </span>
          )}
          {item.currentlyUsedVersion && (
            <span className="ver-pill">Running {item.currentlyUsedVersion}</span>
          )}
          {item.dateLabel && <span>{item.kind === 'stars' ? `Starred ${item.dateLabel}` : item.dateLabel}</span>}
        </div>

        <div className="card-tags">
          {item.customTags.map((tag) => (
            <span key={tag} className="ctag">
              {onToggleFilterTag ? (
                <button
                  type="button"
                  className="ctag-btn"
                  onClick={() => onToggleFilterTag(tag)}
                  title={`Filter by ${tag}`}
                >
                  {tag}
                </button>
              ) : (
                <span>{tag}</span>
              )}
              <button
                type="button"
                className="ctag-x"
                aria-label={`Remove ${tag}`}
                onClick={() => { void handleRemoveModalTag(tag) }}
              >
                ×
              </button>
            </span>
          ))}
          <form
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}
            onSubmit={(e) => {
              e.preventDefault()
              void handleAddModalTag(newTag)
            }}
          >
            <input
              className="input sm"
              style={{ width: 132, height: 26 }}
              list={`detail-tags-${item.key}`}
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              placeholder="Add tag..."
              aria-label="Add tag"
            />
            <datalist id={`detail-tags-${item.key}`}>
              {tagSuggestions.filter((t) => !customLower.has(t.toLowerCase())).slice(0, 30).map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <button type="submit" className="btn sm" style={{ height: 26 }} disabled={!newTag.trim()}>
              + Add tag
            </button>
          </form>
        </div>

        {tagError && (
          <div style={{ fontSize: 12, color: 'var(--status-risk)' }} role="alert">
            {tagError}
          </div>
        )}
      </div>

      <Tabs.Root
        value={activeTab}
        onValueChange={(v) => onTabChange(v as ModalTab)}
        style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}
      >
        <Tabs.List className="modal-tabs" aria-label="Repository details">
          <Tabs.Trigger className="mtab" value="readme">README</Tabs.Trigger>
          <Tabs.Trigger className="mtab" value="releases">
            Releases &amp; Cooldown
            {status === 'upgrade_available' && <span className="dot ready" aria-hidden="true" />}
            {status === 'cooldown' && <span className="dot cooldown" aria-hidden="true" />}
            {status === 'latest_tag_risk' && <span className="dot risk" aria-hidden="true" />}
          </Tabs.Trigger>
          <Tabs.Trigger className="mtab" value="notes">
            Notes
            {hasNotes && <span className="astral-note-dot" aria-hidden="true" />}
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="readme" className="modal-body">
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
            <button
              type="button"
              className="btn sm"
              disabled={readmeLoading}
              onClick={() => { void loadReadme(item, true) }}
            >
              <RefreshCw size={13} className={readmeLoading ? 'animate-spin' : ''} />
              Refresh README
            </button>
          </div>
          {readmeError && (
            <div className="cooldown-callout risk" role="alert">
              <span>{readmeError}</span>
            </div>
          )}
          {readmeLoading && !readme ? (
            <p style={{ color: 'var(--ink-secondary)' }}>Loading README...</p>
          ) : readme ? (
            <MarkdownView repo={{ owner: item.owner, name: item.name, branch: item.defaultBranch }}>
              {readme}
            </MarkdownView>
          ) : null}
        </Tabs.Content>

        <Tabs.Content value="releases" className="modal-body">
          <ReleasesCooldownTab
            item={item}
            releases={releases}
            evaluation={evalToUse}
            loading={releasesLoading}
            error={releasesError}
            copied={copied}
            versionSaving={versionSaving}
            trackedVersionDraft={trackedVersionDraft}
            trackedSourceDraft={trackedSourceDraft}
            onTrackedVersionChange={setTrackedVersionDraft}
            onTrackedSourceChange={setTrackedSourceDraft}
            onSaveTrackedMeta={handleSaveTrackedVersion}
            onUpdateStarVersion={async (ver) => {
              setVersionSaving(true)
              setReleasesError(null)
              try {
                await onUpdateStarVersion(item.id, ver)
                await loadReleases(item, false)
              } catch (err) {
                setReleasesError(errorMessage(err, 'Could not update running version'))
              } finally {
                setVersionSaving(false)
              }
            }}
            onCopyChangelog={() => { void handleCopyChangelog() }}
            onRefresh={() => { void loadReleases(item, true) }}
          />
        </Tabs.Content>

        <Tabs.Content value="notes" className="modal-body">
          <p style={{ margin: '0 0 8px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            Private Markdown note saved in your self-hosted PostgreSQL database. Press Cmd/Ctrl + Enter to save.
          </p>
          <textarea
            className="input box mono"
            style={{ height: 260, padding: 12, resize: 'vertical', lineHeight: 1.55 }}
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void handleSaveNotesClick()
              }
            }}
            placeholder="Write private deployment notes, upgrade gotchas, or config snippets..."
            aria-label="Private repository notes"
          />
          {notesError && (
            <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--status-risk)' }} role="alert">
              {notesError}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
            {notesSaved && (
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--status-ready)' }}>Saved</span>
            )}
            <button
              type="button"
              className="btn primary"
              disabled={notesSaving}
              onClick={() => { void handleSaveNotesClick() }}
            >
              {notesSaving ? 'Saving...' : 'Save note'}
            </button>
          </div>
        </Tabs.Content>
      </Tabs.Root>
    </div>
  )
}
