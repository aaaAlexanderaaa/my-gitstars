import { Check, Copy, RefreshCw } from 'lucide-react'
import {
  formatShortDate,
  type Release,
  type ReleaseEvaluation,
  type WorkbenchCardItem,
} from '@/lib/types'
import { MarkdownView } from './MarkdownView'

interface ReleasesCooldownTabProps {
  item: WorkbenchCardItem
  releases: Release[]
  evaluation: ReleaseEvaluation | null
  loading: boolean
  error: string | null
  copied: boolean
  versionSaving: boolean
  trackedVersionDraft: string
  trackedSourceDraft: string
  onTrackedVersionChange: (val: string) => void
  onTrackedSourceChange: (val: string) => void
  onSaveTrackedMeta: (e: React.FormEvent) => void
  onUpdateStarVersion: (version: string | null) => Promise<void>
  onCopyChangelog: () => void
  onRefresh: () => void
}

export function ReleasesCooldownTab({
  item,
  releases,
  evaluation,
  loading,
  error,
  copied,
  versionSaving,
  trackedVersionDraft,
  trackedSourceDraft,
  onTrackedVersionChange,
  onTrackedSourceChange,
  onSaveTrackedMeta,
  onUpdateStarVersion,
  onCopyChangelog,
  onRefresh,
}: ReleasesCooldownTabProps) {
  const status = evaluation?.upgrade_status ?? 'unknown'
  const cdDays = evaluation?.cooldown_days ?? 7

  return (
    <>
      <div className="version-grid">
        <div className="v-tile">
          <span className="v-label">Running</span>
          <span className="v-val">{item.currentlyUsedVersion || 'Not set'}</span>
          <span className="v-sub">
            {item.source || (item.kind === 'stars' ? 'Selected in my-gitstars' : 'Manual tracking')}
          </span>
        </div>
        <div className="v-tile">
          <span className="v-label">Safe (&gt;= {cdDays}d)</span>
          <span className="v-val">{evaluation?.safe?.tag || 'None yet'}</span>
          <span className="v-sub">
            {evaluation?.safe?.published_at
              ? `${evaluation.safe.age_days ?? 0}d old · ${formatShortDate(evaluation.safe.published_at)}`
              : 'Waiting for cooldown'}
          </span>
        </div>
        <div className="v-tile">
          <span className="v-label">Latest Stable</span>
          <span className="v-val">{evaluation?.latest?.tag || item.latestVersion || 'None'}</span>
          <span className="v-sub">
            {evaluation?.latest?.published_at
              ? `${evaluation.latest.age_days ?? 0}d old · ${formatShortDate(evaluation.latest.published_at)}`
              : 'No stable release fetched'}
          </span>
        </div>
      </div>

      {status === 'upgrade_available' && evaluation?.safe && (
        <div className="cooldown-callout ready">
          <span>
            <strong>{evaluation.safe.tag}</strong> cleared the {cdDays}-day supply-chain cooldown ({evaluation.safe.age_days}d old). Recommended safe upgrade.
          </span>
        </div>
      )}

      {status === 'cooldown' && evaluation?.latest && (
        <div className="cooldown-callout cooldown">
          <span>
            <strong>{evaluation.latest.tag}</strong> shipped {evaluation.latest.age_days}d ago (inside the {cdDays}-day cooldown). Inspect release notes below if patching a critical CVE early.
          </span>
        </div>
      )}

      {status === 'latest_tag_risk' && (
        <div className="cooldown-callout risk">
          <span>
            Currently running unpinned <strong>{item.currentlyUsedVersion}</strong>. Pin to matured stable release{' '}
            <strong>{evaluation?.safe?.tag || evaluation?.latest?.tag || 'a specific tag'}</strong>.
          </span>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          marginBottom: 14,
        }}
      >
        {item.kind === 'stars' ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 12.5, fontWeight: 500 }} htmlFor="star-version-select">
              Running version:
            </label>
            <select
              id="star-version-select"
              className="select-pill"
              value={item.currentlyUsedVersion || ''}
              disabled={versionSaving || loading}
              onChange={(e) => { void onUpdateStarVersion(e.target.value || null) }}
            >
              <option value="">Not using / unset</option>
              {item.currentlyUsedVersion && !releases.some((r) => r.tagName === item.currentlyUsedVersion) && (
                <option value={item.currentlyUsedVersion}>
                  {item.currentlyUsedVersion} (current)
                </option>
              )}
              {releases.map((rel) => (
                <option key={rel.tagName} value={rel.tagName}>
                  {rel.tagName}
                  {rel.isPrerelease ? ' (pre-release)' : ''}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <form
            onSubmit={onSaveTrackedMeta}
            style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
          >
            <input
              className="input sm mono"
              style={{ width: 140 }}
              value={trackedVersionDraft}
              onChange={(e) => onTrackedVersionChange(e.target.value)}
              placeholder="Running version"
              aria-label="Running version"
            />
            <input
              className="input sm mono"
              style={{ width: 140 }}
              value={trackedSourceDraft}
              onChange={(e) => onTrackedSourceChange(e.target.value)}
              placeholder="Source label"
              aria-label="Source label"
            />
            <button type="submit" className="btn sm primary" disabled={versionSaving}>
              {versionSaving ? 'Saving...' : 'Update'}
            </button>
          </form>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button type="button" className="btn sm" onClick={onCopyChangelog} disabled={releases.length === 0}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied' : 'Copy changelog'}
          </button>
          <button type="button" className="btn sm" disabled={loading} onClick={onRefresh}>
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="cooldown-callout risk" role="alert">
          <span>{error}</span>
        </div>
      )}

      {loading && releases.length === 0 ? (
        <p style={{ color: 'var(--ink-secondary)' }}>Loading releases...</p>
      ) : releases.length === 0 ? (
        <p style={{ color: 'var(--ink-secondary)' }}>No GitHub releases cached for this repository yet.</p>
      ) : (
        releases.map((rel) => (
          <div key={rel.tagName} className="release-card">
            <div className="release-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong className="mono" style={{ fontSize: 14 }}>{rel.tagName}</strong>
                {rel.name && rel.name !== rel.tagName && (
                  <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{rel.name}</span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {rel.isPrerelease && <span className="release-badge">Pre-release</span>}
                {rel.tagName === evaluation?.safe?.tag && (
                  <span className="status-pill ready" style={{ padding: '1px 7px' }}>
                    Safe (&gt;={cdDays}d)
                  </span>
                )}
                {rel.publishedAt && (
                  <span className="release-badge">{formatShortDate(rel.publishedAt)}</span>
                )}
              </div>
            </div>
            {rel.body ? (
              <MarkdownView
                compact
                repo={{ owner: item.owner, name: item.name, branch: item.defaultBranch }}
              >
                {rel.body}
              </MarkdownView>
            ) : (
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-muted)' }}>
                No release notes provided.
              </p>
            )}
          </div>
        ))
      )}
    </>
  )
}
