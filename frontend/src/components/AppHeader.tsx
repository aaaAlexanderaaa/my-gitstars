import { useRef } from 'react'
import { Download, LogOut, Moon, RefreshCw, Sun, Trash2, Upload } from 'lucide-react'
import {
  compactNumber,
  formatRelativeTime,
  type SyncStatus,
  type User,
  type WorkspaceTab,
} from '@/lib/types'
import type { ThemeMode } from '@/lib/theme'

interface AppHeaderProps {
  user: User | null
  tab: WorkspaceTab
  onTabChange: (tab: WorkspaceTab) => void
  starredCount: number
  trackedCount: number
  readyCount: number
  cooldownCount: number
  untaggedCount: number
  unfollowedCount: number
  isSyncing: boolean
  syncStatus: SyncStatus | null
  theme: ThemeMode
  onToggleTheme: () => void
  onSync: () => void
  onExport: () => void
  onImportFile: (file: File) => void
  onPruneUnfollowed: () => void
  onLogout: () => void
}

export function AppHeader({
  user,
  tab,
  onTabChange,
  starredCount,
  trackedCount,
  readyCount,
  cooldownCount,
  untaggedCount,
  unfollowedCount,
  isSyncing,
  syncStatus,
  theme,
  onToggleTheme,
  onSync,
  onExport,
  onImportFile,
  onPruneUnfollowed,
  onLogout,
}: AppHeaderProps) {
  const importRef = useRef<HTMLInputElement>(null)
  // Backend `/api/sync/status` already reports `progress` as a 0–100 integer.
  const progressPct = isSyncing ? Math.max(8, Math.min(100, Math.round(syncStatus?.progress ?? 0))) : 0

  return (
    <header className="header">
      <div className="header-left">
        <a href="/dashboard/" className="brand">
          <span className="brand-mark" aria-hidden="true">★</span>
          <span className="brand-text">my-gitstars</span>
        </a>

        <div className="segmented" role="group" aria-label="Workspace">
          <button
            type="button"
            className="seg-btn"
            aria-pressed={tab === 'stars'}
            onClick={() => onTabChange('stars')}
          >
            Stars <span className="seg-count">{compactNumber(starredCount)}</span>
          </button>
          <button
            type="button"
            className="seg-btn"
            aria-pressed={tab === 'tracking'}
            onClick={() => onTabChange('tracking')}
          >
            <span className="tab-full">Release Tracking</span>
            <span className="tab-short">Tracking</span>
            <span className="seg-count">{compactNumber(trackedCount)}</span>
          </button>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn sm"
            onClick={onSync}
            disabled={isSyncing}
            aria-label={isSyncing ? 'Syncing stars' : 'Sync stars'}
          >
            <RefreshCw size={13} className={isSyncing ? 'animate-spin' : ''} />
            <span className="sync-label">{isSyncing ? `Syncing ${progressPct}%` : 'Sync'}</span>
          </button>
          {syncStatus?.lastCompletedAt && (
            <span className="sync-meta">Last sync: {formatRelativeTime(syncStatus.lastCompletedAt)}</span>
          )}
        </div>

        <div className="header-stats">
          <span>Starred<strong>{compactNumber(starredCount)}</strong></span>
          <span className="stat-ready">Upgrade ready<strong>{readyCount}</strong></span>
          <span className="stat-cool">Cooldown<strong>{cooldownCount}</strong></span>
          <span>Untagged<strong>{untaggedCount}</strong></span>
          {unfollowedCount > 0 && <span>Unstarred<strong>{unfollowedCount}</strong></span>}
        </div>
      </div>

      <div className="header-right">
        <button
          type="button"
          className="btn ghost icon-only io-btn"
          onClick={onExport}
          title="Export tags and notes as JSON"
          aria-label="Export tags and notes as JSON"
        >
          <Download size={15} />
        </button>

        <button
          type="button"
          className="btn ghost icon-only io-btn"
          onClick={() => importRef.current?.click()}
          title="Import tags and notes from JSON"
          aria-label="Import tags and notes from JSON"
        >
          <Upload size={15} />
        </button>
        <input
          ref={importRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) onImportFile(file)
          }}
        />

        {unfollowedCount > 0 && (
          <button
            type="button"
            className="btn ghost icon-only io-btn"
            onClick={onPruneUnfollowed}
            title="Delete repositories you no longer star"
            aria-label="Delete repositories you no longer star"
          >
            <Trash2 size={15} />
          </button>
        )}

        <button
          type="button"
          className="btn ghost icon-only"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        {user && (
          <div className="user-chip">
            <span className="avatar">
              {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : (user.username?.[0]?.toUpperCase() ?? '?')}
            </span>
            <span className="user-name">{user.username}</span>
          </div>
        )}

        <button
          type="button"
          className="btn ghost icon-only"
          onClick={onLogout}
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut size={15} />
        </button>
      </div>

      {isSyncing && (
        <div className="sync-progress" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
          <div className="sync-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      )}
    </header>
  )
}
