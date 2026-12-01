import { useMemo, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

interface ManageTagsDialogProps {
  open: boolean
  tags: Array<[string, number]>
  onClose: () => void
  onRenameTag: (fromTag: string, toTag: string) => Promise<void>
  onRequestDeleteTag: (tag: string, count: number) => void
}

export function ManageTagsDialog({
  open,
  tags,
  onClose,
  onRenameTag,
  onRequestDeleteTag,
}: ManageTagsDialogProps) {
  const [query, setQuery] = useState('')
  const [editingTag, setEditingTag] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? tags.filter(([name]) => name.toLowerCase().includes(q)) : tags
  }, [tags, query])

  async function submitRename(fromTag: string) {
    const target = draftName.trim()
    if (!target || target === fromTag) {
      setEditingTag(null)
      setError(null)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onRenameTag(fromTag, target)
      setEditingTag(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename tag')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content narrow">
          <div className="modal-head">
            <div className="modal-title-row">
              <Dialog.Title className="modal-title">Manage custom tags</Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="btn ghost icon-only" aria-label="Close dialog">
                  <X size={16} />
                </button>
              </Dialog.Close>
            </div>
            <Dialog.Description style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              Rename a tag to merge it with an existing tag, or delete a tag across all repositories.
            </Dialog.Description>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                className="input sm"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${tags.length} custom tags...`}
                aria-label="Search custom tags"
              />
              <span className="denom">{filtered.length} of {tags.length}</span>
            </div>
            {error && (
              <div style={{ fontSize: 12.5, color: 'var(--status-risk)' }} role="alert">
                {error}
              </div>
            )}
          </div>

          <div className="modal-body" style={{ padding: '8px 14px' }}>
            {filtered.length === 0 ? (
              <p style={{ textAlign: 'center', color: 'var(--ink-secondary)', padding: '24px 0' }}>
                No matching custom tags.
              </p>
            ) : (
              filtered.map(([name, count]) => {
                const isEditing = editingTag === name
                return (
                  <div
                    key={name}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 6px',
                      borderBottom: '1px solid var(--hairline-soft)',
                    }}
                  >
                    {isEditing ? (
                      <form
                        style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }}
                        onSubmit={(e) => {
                          e.preventDefault()
                          void submitRename(name)
                        }}
                      >
                        <input
                          className="input sm"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          autoFocus
                          aria-label={`New name for ${name}`}
                        />
                        <button type="submit" className="btn sm primary" disabled={saving}>
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => { setEditingTag(null); setError(null) }}
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <span className="ctag" style={{ padding: '1px 9px' }}>{name}</span>
                          <span className="facet-count">{count} repos</span>
                        </span>
                        <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn sm ghost"
                            onClick={() => {
                              setEditingTag(name)
                              setDraftName(name)
                              setError(null)
                            }}
                          >
                            Rename / Merge
                          </button>
                          <button
                            type="button"
                            className="btn sm danger-ghost"
                            onClick={() => onRequestDeleteTag(name, count)}
                          >
                            Delete
                          </button>
                        </span>
                      </>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
