import * as AlertDialog from '@radix-ui/react-alert-dialog'

export interface ConfirmDialogState {
  title: string
  description: string
  confirmLabel: string
  destructive?: boolean
  onConfirm: () => void | Promise<void>
}

interface ConfirmDialogProps {
  dialog: ConfirmDialogState | null
  busy?: boolean
  onClose: () => void
}

export function ConfirmDialog({ dialog, busy, onClose }: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open={Boolean(dialog)} onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="dialog-overlay" />
        <AlertDialog.Content className="dialog-content alert">
          <AlertDialog.Title style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
            {dialog?.title}
          </AlertDialog.Title>
          <AlertDialog.Description style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
            {dialog?.description}
          </AlertDialog.Description>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <AlertDialog.Cancel asChild>
              <button type="button" className="btn" disabled={busy}>
                Cancel
              </button>
            </AlertDialog.Cancel>
            <button
              type="button"
              className={`btn ${dialog?.destructive ? 'danger' : 'primary'}`}
              disabled={busy}
              onClick={async () => {
                if (!dialog) return
                try {
                  await dialog.onConfirm()
                } finally {
                  onClose()
                }
              }}
            >
              {busy ? 'Working...' : dialog?.confirmLabel}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
