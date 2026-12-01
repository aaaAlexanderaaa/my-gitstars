import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { parseFilterExpression } from '@/lib/filter-expression'
import {
  computeFacetBuckets,
  effectiveStatus,
  filterAndSortItems,
  starRepoToCard,
  trackedRepoToCard,
} from '@/lib/filter-repos'
import { applyTheme, getInitialTheme, type ThemeMode } from '@/lib/theme'
import {
  defaultPanelForTab,
  parseUrlState,
  writeUrlState,
  type WorkbenchUrlState,
} from '@/lib/url-state'
import type { ModalTab, QuickFilterKey, SortKey, ViewMode, WorkbenchCardItem, WorkspaceTab } from '@/lib/types'
import { useWorkbenchData } from '@/hooks/useWorkbenchData'
import { AppHeader } from '@/components/AppHeader'
import { FilterSidebar } from '@/components/FilterSidebar'
import { WorkspaceToolbar } from '@/components/WorkspaceToolbar'
import { MasonryBoard } from '@/components/MasonryBoard'
import { CompactSplitView } from '@/components/CompactSplitView'
import { RepoDetailDrawer } from '@/components/RepoDetailDrawer'
import { ManageTagsDialog } from '@/components/ManageTagsDialog'
import { TrackRepoDialog } from '@/components/TrackRepoDialog'
import { ConfirmDialog, type ConfirmDialogState } from '@/components/ConfirmDialog'

function useIsWideSplit(): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
    return window.matchMedia('(min-width: 860px)').matches
  })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(min-width: 860px)')
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches)
    setMatches(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return matches
}

export function DashboardPage() {
  const data = useWorkbenchData()
  const [urlState, setUrlState] = useState<WorkbenchUrlState>(() => parseUrlState(window.location.search))
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [manageTagsOpen, setManageTagsOpen] = useState(false)
  const [trackDialogOpen, setTrackDialogOpen] = useState(false)
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [isBulkTagging, setIsBulkTagging] = useState(false)

  const searchInputRef = useRef<HTMLInputElement>(null)
  const isWideSplit = useIsWideSplit()
  const isDockedSplit = urlState.view === 'compact' && isWideSplit

  const updateUrl = useCallback(
    (updater: (prev: WorkbenchUrlState) => WorkbenchUrlState, historyMode: 'replace' | 'push' = 'replace') => {
      setUrlState((prev) => {
        const next = updater(prev)
        writeUrlState(next, historyMode)
        return next
      })
    },
    [],
  )

  // Keep Back/Forward browser navigation in sync with URL state.
  useEffect(() => {
    const onPopState = () => setUrlState(parseUrlState(window.location.search))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const starCards = useMemo(
    () => data.repositories.map((repo) => starRepoToCard(repo, data.evaluations[repo.id] ?? null)),
    [data.repositories, data.evaluations],
  )

  const trackedCards = useMemo(
    () => data.trackedRepos.map((repo) => trackedRepoToCard(repo)),
    [data.trackedRepos],
  )

  const activeScopeCards = urlState.tab === 'tracking' ? trackedCards : starCards

  const parsedExpressions = useMemo(() => {
    return urlState.expr
      .map((raw, idx) => {
        try {
          const node = parseFilterExpression(raw)
          return node ? { id: `${idx}:${raw}`, raw, node } : null
        } catch {
          return null
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
  }, [urlState.expr])

  const filteredCards = useMemo(
    () =>
      filterAndSortItems(activeScopeCards, {
        searchQuery: urlState.q,
        selectedTags: urlState.tags,
        advancedFilters: parsedExpressions,
        quickFilters: urlState.quick,
        sort: urlState.sort,
      }),
    [activeScopeCards, urlState.q, urlState.tags, parsedExpressions, urlState.quick, urlState.sort],
  )

  const followedStarCards = useMemo(
    () => starCards.filter((c) => c.isFollowed),
    [starCards],
  )

  const facets = useMemo(
    () => computeFacetBuckets(filteredCards, urlState.tab === 'tracking' ? trackedCards : followedStarCards),
    [filteredCards, urlState.tab, trackedCards, followedStarCards],
  )

  const allCustomTagCounts = useMemo(
    () => computeFacetBuckets(followedStarCards, followedStarCards).customTags,
    [followedStarCards],
  )

  const tagSuggestions = useMemo(
    () => allCustomTagCounts.map(([tag]) => tag),
    [allCustomTagCounts],
  )

  const openedItem = useMemo(() => {
    if (!urlState.repo) return null
    const inCurrent = activeScopeCards.find(
      (item) => item.key === urlState.repo || item.fullName.toLowerCase() === urlState.repo?.toLowerCase(),
    )
    if (inCurrent) return inCurrent
    return [...starCards, ...trackedCards].find(
      (item) => item.key === urlState.repo || item.fullName.toLowerCase() === urlState.repo?.toLowerCase(),
    ) ?? null
  }, [urlState.repo, activeScopeCards, starCards, trackedCards])

  // In desktop Compact (Astral 3-column) mode, always dock the active filtered item in the right pane.
  const dockedItem = useMemo(() => {
    if (!isDockedSplit) return null
    if (openedItem && filteredCards.some((c) => c.key === openedItem.key)) return openedItem
    return filteredCards[0] ?? null
  }, [isDockedSplit, openedItem, filteredCards])

  const drawerItem = isDockedSplit ? null : openedItem

  const drawerIndex = useMemo(
    () => (drawerItem ? filteredCards.findIndex((c) => c.key === drawerItem.key) : -1),
    [filteredCards, drawerItem],
  )

  const dockedIndex = useMemo(
    () => (dockedItem ? filteredCards.findIndex((c) => c.key === dockedItem.key) : -1),
    [filteredCards, dockedItem],
  )

  // Keyboard shortcuts: "/" or Cmd/Ctrl+K focuses search; Esc closes mobile filters;
  // ArrowUp/ArrowDown or j/k steps through repositories in Astral docked split view.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tagName = document.activeElement?.tagName
      const isEditing = tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT'
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }
      if (e.key === '/' && !isEditing) {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }
      if (e.key === 'Escape' && mobileFiltersOpen) {
        setMobileFiltersOpen(false)
        return
      }
      if (
        isDockedSplit &&
        !isEditing &&
        !manageTagsOpen &&
        !trackDialogOpen &&
        !confirmState &&
        filteredCards.length > 0
      ) {
        if (e.key === 'ArrowDown' || e.key === 'j') {
          e.preventDefault()
          const nextIdx = Math.min(filteredCards.length - 1, Math.max(0, dockedIndex + 1))
          updateUrl((prev) => ({ ...prev, repo: filteredCards[nextIdx].key }), 'replace')
        } else if (e.key === 'ArrowUp' || e.key === 'k') {
          e.preventDefault()
          const prevIdx = Math.max(0, dockedIndex <= 0 ? 0 : dockedIndex - 1)
          updateUrl((prev) => ({ ...prev, repo: filteredCards[prevIdx].key }), 'replace')
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileFiltersOpen, isDockedSplit, manageTagsOpen, trackDialogOpen, confirmState, filteredCards, dockedIndex, updateUrl])

  const readyCount = useMemo(
    () => followedStarCards.filter((c) => effectiveStatus(c) === 'upgrade_available').length +
      trackedCards.filter((c) => effectiveStatus(c) === 'upgrade_available').length,
    [followedStarCards, trackedCards],
  )

  const cooldownCount = useMemo(
    () => followedStarCards.filter((c) => effectiveStatus(c) === 'cooldown').length +
      trackedCards.filter((c) => effectiveStatus(c) === 'cooldown').length,
    [followedStarCards, trackedCards],
  )

  const untaggedCount = useMemo(
    () => followedStarCards.filter((c) => c.customTags.length === 0).length,
    [followedStarCards],
  )

  const unfollowedCount = useMemo(
    () => data.stats?.unfollowed ?? starCards.filter((c) => !c.isFollowed).length,
    [data.stats, starCards],
  )

  const scopeDenominator = urlState.tab === 'tracking'
    ? trackedCards.length
    : urlState.quick.includes('unstarred')
      ? unfollowedCount
      : followedStarCards.length

  const hasActiveFilters = Boolean(
    urlState.q.trim() || urlState.tags.length > 0 || urlState.expr.length > 0 || urlState.quick.length > 0,
  )

  function toggleTheme() {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    applyTheme(next)
  }

  function handleTabChange(nextTab: WorkspaceTab) {
    updateUrl(
      (prev) => ({
        ...prev,
        tab: nextTab,
        quick: prev.quick.filter((q) => (nextTab === 'tracking' ? ['ready', 'cooldown', 'risk', 'untagged'].includes(q) : true)),
        repo: null,
        panel: defaultPanelForTab(nextTab),
      }),
      'push',
    )
  }

  function handleViewChange(nextView: ViewMode) {
    updateUrl((prev) => ({
      ...prev,
      view: nextView,
      // Leaving Compact returns to the unobstructed full-width Masonry board.
      repo: nextView === 'cards' ? null : prev.repo,
    }))
  }

  function handleOpenDetails(item: WorkbenchCardItem, preferredTab?: ModalTab) {
    updateUrl(
      (prev) => ({
        ...prev,
        repo: item.key,
        panel: preferredTab ?? (isDockedSplit || prev.repo ? prev.panel : defaultPanelForTab(prev.tab)),
      }),
      isDockedSplit ? 'replace' : 'push',
    )
  }

  function handleToggleTag(tag: string) {
    updateUrl((prev) => {
      const exists = prev.tags.some((t) => t.toLowerCase() === tag.toLowerCase())
      return {
        ...prev,
        tags: exists ? prev.tags.filter((t) => t.toLowerCase() !== tag.toLowerCase()) : [...prev.tags, tag],
      }
    })
  }

  function handleToggleQuick(key: QuickFilterKey) {
    updateUrl((prev) => ({
      ...prev,
      quick: prev.quick.includes(key) ? prev.quick.filter((q) => q !== key) : [...prev.quick, key],
    }))
  }

  function clearAllFilters() {
    updateUrl((prev) => ({ ...prev, q: '', tags: [], expr: [], quick: [] }))
  }

  function requestBulkTag(action: 'add' | 'delete', tagText: string) {
    const targetIds = filteredCards.filter((c) => c.kind === 'stars').map((c) => c.id)
    if (targetIds.length === 0) return
    setConfirmState({
      title: action === 'add' ? `Add "${tagText}" to ${targetIds.length} repositories?` : `Remove "${tagText}" from ${targetIds.length} repositories?`,
      description:
        action === 'add'
          ? `This will add the custom tag "${tagText}" to all ${targetIds.length} currently shown repositories.`
          : `This will remove "${tagText}" from all ${targetIds.length} currently shown repositories.`,
      confirmLabel: action === 'add' ? `Add to ${targetIds.length}` : `Remove from ${targetIds.length}`,
      destructive: action === 'delete',
      onConfirm: async () => {
        setConfirmBusy(true)
        setIsBulkTagging(true)
        try {
          await data.bulkTagStars(targetIds, action, tagText)
        } catch (err) {
          data.reportError(err, action === 'add' ? 'Failed to add tag to repositories' : 'Failed to remove tag from repositories')
        } finally {
          setIsBulkTagging(false)
          setConfirmBusy(false)
        }
      },
    })
  }

  function requestDeleteGlobalTag(tag: string, count: number) {
    setConfirmState({
      title: `Delete tag "${tag}"?`,
      description: `This removes "${tag}" from ${count} starred repositories. Repository notes and GitHub stars remain untouched.`,
      confirmLabel: 'Delete tag',
      destructive: true,
      onConfirm: async () => {
        setConfirmBusy(true)
        try {
          await data.deleteGlobalTag(tag)
        } catch (err) {
          data.reportError(err, `Failed to delete tag "${tag}"`)
        } finally {
          setConfirmBusy(false)
        }
      },
    })
  }

  function requestPruneUnfollowed() {
    setConfirmState({
      title: `Delete ${unfollowedCount} unstarred repositories?`,
      description: 'These repositories were previously unstarred on GitHub. Pruning removes their cached rows, custom tags, and notes permanently.',
      confirmLabel: `Delete ${unfollowedCount} unstarred`,
      destructive: true,
      onConfirm: async () => {
        setConfirmBusy(true)
        try {
          await data.pruneUnfollowed()
        } catch (err) {
          data.reportError(err, 'Failed to prune unstarred repositories')
        } finally {
          setConfirmBusy(false)
        }
      },
    })
  }

  function requestDeleteTracked(item: WorkbenchCardItem) {
    setConfirmState({
      title: `Stop tracking ${item.fullName}?`,
      description: 'Removes this repository from Release Tracking and deletes its cached release rows. Your GitHub stars are untouched.',
      confirmLabel: 'Remove from tracking',
      destructive: true,
      onConfirm: async () => {
        setConfirmBusy(true)
        try {
          await data.deleteTrackedRepo(item.id)
          updateUrl((prev) => ({ ...prev, repo: null }), 'replace')
        } catch (err) {
          data.reportError(err, `Failed to remove ${item.fullName} from tracking`)
        } finally {
          setConfirmBusy(false)
        }
      },
    })
  }

  const emptyTitle =
    activeScopeCards.length === 0
      ? urlState.tab === 'tracking'
        ? 'No repositories tracked yet. Add an owner/repo or sync via POST /api/tracking/repos/sync.'
        : 'No starred repositories cached yet. Press Sync to import your GitHub stars.'
      : 'No repositories match the current filters.'

  const emptyActionLabel =
    activeScopeCards.length === 0
      ? urlState.tab === 'tracking'
        ? 'Track repository'
        : 'Sync GitHub stars'
      : 'Clear filters'

  const onEmptyAction =
    activeScopeCards.length === 0
      ? urlState.tab === 'tracking'
        ? () => setTrackDialogOpen(true)
        : () => { void data.startSync() }
      : clearAllFilters

  return (
    <div className="app-shell">
      <AppHeader
        user={data.user}
        tab={urlState.tab}
        onTabChange={handleTabChange}
        starredCount={followedStarCards.length}
        trackedCount={trackedCards.length}
        readyCount={readyCount}
        cooldownCount={cooldownCount}
        untaggedCount={untaggedCount}
        unfollowedCount={unfollowedCount}
        isSyncing={data.isSyncing}
        syncStatus={data.syncStatus}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSync={() => { void data.startSync() }}
        onExport={() => { void data.exportJson() }}
        onImportFile={(file) => { void data.importJsonFile(file) }}
        onPruneUnfollowed={requestPruneUnfollowed}
        onLogout={() => { void data.logout() }}
      />

      {data.banner && (
        <div className={`banner-bar ${data.banner.kind === 'error' ? 'error' : ''}`} role={data.banner.kind === 'error' ? 'alert' : 'status'}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={14} style={{ flexShrink: 0 }} />
            {data.banner.text}
          </span>
          <button
            type="button"
            className="btn ghost icon-only"
            style={{ width: 24, height: 24 }}
            onClick={() => data.setBanner(null)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="body-shell">
        <FilterSidebar
          open={mobileFiltersOpen}
          onCloseMobile={() => setMobileFiltersOpen(false)}
          facets={facets}
          selectedTags={urlState.tags}
          advancedExpressions={parsedExpressions.map((e) => ({ id: e.id, raw: e.raw }))}
          hasActiveFilters={hasActiveFilters}
          showManageCustomTags={urlState.tab === 'stars'}
          onToggleTag={handleToggleTag}
          onAddExpression={(raw) => updateUrl((prev) => ({ ...prev, expr: [...prev.expr, raw] }))}
          onRemoveExpression={(id) => {
            const idx = Number(id.split(':')[0])
            updateUrl((prev) => ({ ...prev, expr: prev.expr.filter((_, i) => i !== idx) }))
          }}
          onClearAll={clearAllFilters}
          onOpenManageTags={() => setManageTagsOpen(true)}
        />

        <main className="workspace">
          <WorkspaceToolbar
            tab={urlState.tab}
            searchInputRef={searchInputRef}
            searchQuery={urlState.q}
            onSearchChange={(q) => updateUrl((prev) => ({ ...prev, q }))}
            sort={urlState.sort}
            onSortChange={(sort: SortKey) => updateUrl((prev) => ({ ...prev, sort }))}
            view={urlState.view}
            onViewChange={handleViewChange}
            quickFilters={urlState.quick}
            onToggleQuickFilter={handleToggleQuick}
            selectedTags={urlState.tags}
            onRemoveSelectedTag={handleToggleTag}
            onClearAllFilters={clearAllFilters}
            visibleTotal={filteredCards.length}
            scopeTotal={scopeDenominator}
            tagSuggestions={tagSuggestions}
            isBulkTagging={isBulkTagging}
            onBulkTag={requestBulkTag}
            isRefreshingTracked={data.isRefreshingTracked}
            onOpenTrackDialog={() => setTrackDialogOpen(true)}
            onRefreshTracked={() => { void data.refreshTrackedReleases() }}
            onOpenMobileFilters={() => setMobileFiltersOpen(true)}
          />

          {urlState.view === 'compact' ? (
            <CompactSplitView
              items={filteredCards}
              totalInScope={activeScopeCards.length}
              loading={data.isLoading}
              isDockedSplit={isDockedSplit}
              selectedItem={isDockedSplit ? dockedItem : drawerItem}
              activeTab={urlState.panel}
              emptyTitle={emptyTitle}
              emptyActionLabel={emptyActionLabel}
              onEmptyAction={onEmptyAction}
              tagSuggestions={tagSuggestions}
              onSelectItem={(item) => handleOpenDetails(item)}
              onTabChange={(panel: ModalTab) => updateUrl((prev) => ({ ...prev, panel }), 'replace')}
              onToggleFilterTag={handleToggleTag}
              onAddTag={data.addTag}
              onRemoveTag={data.removeTag}
              onSaveNotes={data.saveNotes}
              onUpdateStarVersion={data.updateStarVersion}
              onUpdateTrackedMeta={data.updateTrackedMeta}
              onRequestDeleteTracked={requestDeleteTracked}
              onEvaluationUpdated={data.updateEvaluation}
            />
          ) : (
            <MasonryBoard
              items={filteredCards}
              totalInScope={activeScopeCards.length}
              selectedKey={drawerItem?.key ?? null}
              loading={data.isLoading}
              emptyTitle={emptyTitle}
              emptyActionLabel={emptyActionLabel}
              onEmptyAction={onEmptyAction}
              selectedTags={urlState.tags}
              tagSuggestions={tagSuggestions}
              onToggleFilterTag={handleToggleTag}
              onAddTag={data.addTag}
              onRemoveTag={data.removeTag}
              onOpenDetails={handleOpenDetails}
            />
          )}
        </main>
      </div>

      <RepoDetailDrawer
        item={drawerItem}
        activeTab={urlState.panel}
        tagSuggestions={tagSuggestions}
        positionLabel={drawerIndex >= 0 ? `${drawerIndex + 1} / ${filteredCards.length}` : undefined}
        hasPrev={drawerIndex > 0}
        hasNext={drawerIndex >= 0 && drawerIndex < filteredCards.length - 1}
        onSelectPrev={
          drawerIndex > 0 ? () => updateUrl((prev) => ({ ...prev, repo: filteredCards[drawerIndex - 1].key }), 'replace') : undefined
        }
        onSelectNext={
          drawerIndex >= 0 && drawerIndex < filteredCards.length - 1
            ? () => updateUrl((prev) => ({ ...prev, repo: filteredCards[drawerIndex + 1].key }), 'replace')
            : undefined
        }
        onTabChange={(panel: ModalTab) => updateUrl((prev) => ({ ...prev, panel }), 'replace')}
        onClose={() => updateUrl((prev) => ({ ...prev, repo: null, panel: defaultPanelForTab(prev.tab) }), 'replace')}
        onToggleFilterTag={handleToggleTag}
        onAddTag={data.addTag}
        onRemoveTag={data.removeTag}
        onSaveNotes={data.saveNotes}
        onUpdateStarVersion={data.updateStarVersion}
        onUpdateTrackedMeta={data.updateTrackedMeta}
        onRequestDeleteTracked={requestDeleteTracked}
        onEvaluationUpdated={data.updateEvaluation}
      />

      <ManageTagsDialog
        open={manageTagsOpen}
        tags={allCustomTagCounts}
        onClose={() => setManageTagsOpen(false)}
        onRenameTag={data.renameGlobalTag}
        onRequestDeleteTag={requestDeleteGlobalTag}
      />

      <TrackRepoDialog
        open={trackDialogOpen}
        onClose={() => setTrackDialogOpen(false)}
        onSubmit={data.addTrackedRepo}
      />

      <ConfirmDialog
        dialog={confirmState}
        busy={confirmBusy}
        onClose={() => setConfirmState(null)}
      />
    </div>
  )
}
