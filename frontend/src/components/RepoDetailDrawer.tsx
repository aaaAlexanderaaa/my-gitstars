import * as Dialog from '@radix-ui/react-dialog'
import { RepoDetailPane, type RepoDetailPaneProps } from './RepoDetailPane'
import type { WorkbenchCardItem } from '@/lib/types'

interface RepoDetailDrawerProps extends Omit<RepoDetailPaneProps, 'item' | 'variant'> {
  item: WorkbenchCardItem | null
  onClose: () => void
}

/**
 * Right-side fan-out sheet built on Radix Dialog.
 * Used in Cards (Masonry) view and narrow Compact viewports (< 860px) so the
 * Masonry columns stay untouched with 0px reflow and Esc returns focus cleanly.
 */
export function RepoDetailDrawer({ item, onClose, ...paneProps }: RepoDetailDrawerProps) {
  return (
    <Dialog.Root open={Boolean(item)} onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="detail-drawer-overlay" />
        <Dialog.Content className="detail-drawer-content">
          {item && (
            <RepoDetailPane
              {...paneProps}
              item={item}
              variant="drawer"
              onClose={onClose}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
