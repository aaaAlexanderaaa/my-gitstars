import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

interface TrackRepoDialogProps {
  open: boolean
  onClose: () => void
  onSubmit: (payload: {
    repo: string
    currently_used_version: string | null
    source: string | null
    notes: string | null
    tags: string[]
    refresh: boolean
  }) => Promise<void>
}

export function TrackRepoDialog({ open, onClose, onSubmit }: TrackRepoDialogProps) {
  const [repo, setRepo] = useState('')
  const [version, setVersion] = useState('')
  const [source, setSource] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [notes, setNotes] = useState('')
  const [refreshNow, setRefreshNow] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const tags = tagsText
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      await onSubmit({
        repo: repo.trim().toLowerCase(),
        currently_used_version: version.trim() || null,
        source: source.trim() || null,
        notes: notes.trim() || null,
        tags,
        refresh: refreshNow,
      })
      setRepo('')
      setVersion('')
      setSource('')
      setTagsText('')
      setNotes('')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add tracked repository')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => { if (!isOpen && !submitting) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content narrow">
          <div className="modal-head">
            <div className="modal-title-row">
              <Dialog.Title className="modal-title">Track repository releases</Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="btn ghost icon-only" aria-label="Close dialog">
                  <X size={16} />
                </button>
              </Dialog.Close>
            </div>
            <Dialog.Description style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              Register any public or accessible GitHub owner/repo without starring it on GitHub.
            </Dialog.Description>
          </div>

          <form onSubmit={handleSubmit} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {error && (
              <div style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--status-risk-bg)', color: 'var(--status-risk)', fontSize: 13 }} role="alert">
                {error}
              </div>
            )}

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 500 }}>
              Repository (owner/repo)
              <input
                className="input box mono"
                required
                placeholder="traefik/traefik"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 500 }}>
                Currently used version
                <input
                  className="input box mono"
                  placeholder="3.2.1 or latest"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 500 }}>
                Source label (optional)
                <input
                  className="input box mono"
                  placeholder="compose-edge"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                />
              </label>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 500 }}>
              Tags (comma or space separated, optional)
              <input
                className="input box"
                placeholder="infra, proxy"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 500 }}>
              Notes (optional)
              <textarea
                className="input box"
                style={{ height: 76, padding: '8px 11px', resize: 'vertical' }}
                placeholder="Upgrade constraints or deployment context..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={refreshNow}
                onChange={(e) => setRefreshNow(e.target.checked)}
              />
              Fetch latest GitHub releases immediately
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" className="btn" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={submitting || !repo.trim()}>
                {submitting ? 'Saving...' : 'Save tracked repo'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
