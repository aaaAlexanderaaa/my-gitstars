/**
 * Central data loader and mutation hook for the workbench.
 *
 * Fetches full repository metadata ONCE into client memory (`GET /api/repos`,
 * `GET /api/releases/evaluations`, `GET /api/tracking/repos`) so scrolling,
 * searching, sorting, and 100+ tag faceting issue ZERO extra backend requests.
 * Sync polling runs ONLY while a star sync job is active and stops when idle.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, apiGet, apiSend, errorMessage } from '@/lib/api'
import type {
  ReleaseEvaluation,
  Repository,
  Stats,
  SyncStatus,
  TrackedRepository,
  User,
  WorkbenchCardItem,
} from '@/lib/types'

export interface BannerState {
  kind: 'info' | 'error'
  text: string
}

export function useWorkbenchData() {
  const [user, setUser] = useState<User | null>(null)
  const [repositories, setRepositories] = useState<Repository[]>([])
  const [evaluations, setEvaluations] = useState<Record<number, ReleaseEvaluation>>({})
  const [trackedRepos, setTrackedRepos] = useState<TrackedRepository[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSyncing, setIsSyncing] = useState(false)
  const [isRefreshingTracked, setIsRefreshingTracked] = useState(false)
  const [banner, setBanner] = useState<BannerState | null>(null)

  const pollTimerRef = useRef<number | null>(null)

  const handleUnauthorized = useCallback(() => {
    window.location.replace('/')
  }, [])

  const reportError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof ApiError && err.isUnauthorized) {
        handleUnauthorized()
        return
      }
      setBanner({ kind: 'error', text: errorMessage(err, fallback) })
    },
    [handleUnauthorized],
  )

  const loadAllData = useCallback(async () => {
    const [reposRes, statsRes, evalRes, trackedRes, syncRes] = await Promise.allSettled([
      apiGet<{ repos: Repository[] }>('/api/repos?includeUnfollowed=true'),
      apiGet<Stats>('/api/stats'),
      apiGet<{ evaluations: Record<number, ReleaseEvaluation> }>('/api/releases/evaluations'),
      apiGet<{ repos: TrackedRepository[] }>('/api/tracking/repos'),
      apiGet<SyncStatus>('/api/sync/status'),
    ])

    if (reposRes.status === 'rejected') {
      throw reposRes.reason
    }
    setRepositories(reposRes.value.repos || [])

    if (statsRes.status === 'fulfilled') setStats(statsRes.value)
    if (evalRes.status === 'fulfilled') setEvaluations(evalRes.value.evaluations || {})
    if (trackedRes.status === 'fulfilled') {
      setTrackedRepos(trackedRes.value.repos || [])
    } else {
      setBanner({ kind: 'error', text: errorMessage(trackedRes.reason, 'Failed to load tracked repositories') })
    }
    if (syncRes.status === 'fulfilled') {
      setSyncStatus(syncRes.value)
      const active = syncRes.value.status === 'pending' || syncRes.value.status === 'in_progress'
      setIsSyncing(active)
    }
  }, [])

  // Initial single-shot load.
  useEffect(() => {
    let cancelled = false
    async function boot() {
      try {
        const currentUser = await apiGet<User>('/auth/user')
        if (cancelled) return
        setUser(currentUser)
        await loadAllData()
      } catch (err) {
        if (cancelled) return
        reportError(err, 'Failed to load your repositories')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    void boot()
    return () => { cancelled = true }
  }, [loadAllData, reportError])

  // Smart sync polling: runs ONLY while `isSyncing` is true, stops immediately on completion/failure.
  useEffect(() => {
    if (!isSyncing) {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current)
        pollTimerRef.current = null
      }
      return
    }

    const tick = async () => {
      try {
        const next = await apiGet<SyncStatus>('/api/sync/status')
        setSyncStatus(next)
        const stillRunning = next.status === 'pending' || next.status === 'in_progress'
        if (!stillRunning) {
          setIsSyncing(false)
          if (next.status === 'failed' && next.error) {
            setBanner({ kind: 'error', text: `Sync failed: ${next.error}` })
          }
          await loadAllData()
        }
      } catch (err) {
        setIsSyncing(false)
        reportError(err, 'Lost contact while checking sync progress')
      }
    }

    pollTimerRef.current = window.setInterval(() => { void tick() }, 3000)
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current)
        pollTimerRef.current = null
      }
    }
  }, [isSyncing, loadAllData, reportError])

  const startSync = useCallback(async () => {
    try {
      setBanner(null)
      setIsSyncing(true)
      await apiSend('POST', '/api/sync')
      const next = await apiGet<SyncStatus>('/api/sync/status')
      setSyncStatus(next)
    } catch (err) {
      setIsSyncing(false)
      reportError(err, 'Failed to start GitHub sync')
    }
  }, [reportError])

  const addTag = useCallback(async (item: WorkbenchCardItem, tag: string) => {
    if (item.kind === 'stars') {
      const updated = await apiSend<{ tags?: string[]; customTags?: string[] }>(
        'POST',
        `/api/repos/${item.id}/tags`,
        { tags: tag },
      )
      const nextTags = updated?.customTags || updated?.tags || Array.from(new Set([...item.customTags, tag]))
      setRepositories((prev) => prev.map((r) => (r.id === item.id ? { ...r, customTags: nextTags } : r)))
    } else {
      const incoming = tag.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean)
      const merged = Array.from(new Set([...item.customTags, ...incoming]))
      const res = await apiSend<{ repo: TrackedRepository }>('PATCH', `/api/tracking/repos/${item.id}`, {
        tags: merged,
      })
      if (res?.repo) {
        setTrackedRepos((prev) => prev.map((r) => (r.id === item.id ? res.repo : r)))
      }
    }
  }, [])

  const removeTag = useCallback(async (item: WorkbenchCardItem, tag: string) => {
    if (item.kind === 'stars') {
      // Backend `DELETE /api/repos/:id/tags` validates `req.body.tags` (plural).
      const updated = await apiSend<{ tags?: string[]; customTags?: string[] }>(
        'DELETE',
        `/api/repos/${item.id}/tags`,
        { tags: [tag] },
      )
      const nextTags = updated?.customTags || updated?.tags || item.customTags.filter((t) => t !== tag)
      setRepositories((prev) => prev.map((r) => (r.id === item.id ? { ...r, customTags: nextTags } : r)))
    } else {
      const nextTags = item.customTags.filter((t) => t !== tag)
      const res = await apiSend<{ repo: TrackedRepository }>('PATCH', `/api/tracking/repos/${item.id}`, {
        tags: nextTags,
      })
      if (res?.repo) {
        setTrackedRepos((prev) => prev.map((r) => (r.id === item.id ? res.repo : r)))
      }
    }
  }, [])

  const saveNotes = useCallback(async (item: WorkbenchCardItem, notes: string) => {
    if (item.kind === 'stars') {
      await apiSend('PUT', `/api/repos/${item.id}/notes`, { notes })
      setRepositories((prev) => prev.map((r) => (r.id === item.id ? { ...r, notes } : r)))
    } else {
      const res = await apiSend<{ repo: TrackedRepository }>('PATCH', `/api/tracking/repos/${item.id}`, {
        notes,
      })
      if (res?.repo) {
        setTrackedRepos((prev) => prev.map((r) => (r.id === item.id ? res.repo : r)))
      }
    }
  }, [])

  const updateStarVersion = useCallback(async (repoId: number, version: string | null) => {
    const res = await apiSend<{
      repo: {
        latestVersion: string | null
        currentlyUsedVersion: string | null
        updateAvailable: boolean
        effectiveVersion: string | null
      }
    }>('PATCH', `/api/releases/repo/${repoId}/version`, { currentlyUsedVersion: version })
    if (res?.repo) {
      setRepositories((prev) =>
        prev.map((r) => (r.id === repoId ? { ...r, ...res.repo } : r)),
      )
    }
  }, [])

  const bulkTagStars = useCallback(
    async (repoIds: number[], action: 'add' | 'delete', tag: string) => {
      // Backend `POST /api/repos/bulk-tags` accepts action: "add" | "delete".
      await apiSend('POST', '/api/repos/bulk-tags', {
        repoIds,
        tags: [tag],
        action,
      })
      await loadAllData()
    },
    [loadAllData],
  )

  const renameGlobalTag = useCallback(
    async (fromTag: string, toTag: string) => {
      // Backend `PATCH /api/tags/:tag` expects `{ tag: newName }`.
      await apiSend('PATCH', `/api/tags/${encodeURIComponent(fromTag)}`, { tag: toTag })
      await loadAllData()
    },
    [loadAllData],
  )

  const deleteGlobalTag = useCallback(
    async (tag: string) => {
      await apiSend('DELETE', `/api/tags/${encodeURIComponent(tag)}`)
      await loadAllData()
    },
    [loadAllData],
  )

  const pruneUnfollowed = useCallback(async () => {
    await apiSend('DELETE', '/api/repos/unfollowed')
    await loadAllData()
  }, [loadAllData])

  const addTrackedRepo = useCallback(
    async (payload: {
      repo: string
      currently_used_version: string | null
      source: string | null
      notes: string | null
      tags: string[]
      refresh: boolean
    }) => {
      const res = await apiSend<{ repo: TrackedRepository; refresh_error?: string }>(
        'POST',
        '/api/tracking/repos',
        payload,
      )
      if (res?.refresh_error) {
        setBanner({ kind: 'info', text: `Saved ${payload.repo}, but release fetch reported: ${res.refresh_error}` })
      }
      const list = await apiGet<{ repos: TrackedRepository[] }>('/api/tracking/repos')
      setTrackedRepos(list.repos || [])
    },
    [],
  )

  const updateTrackedMeta = useCallback(
    async (trackedId: number, patch: { currently_used_version?: string | null; source?: string | null }) => {
      const res = await apiSend<{ repo: TrackedRepository }>('PATCH', `/api/tracking/repos/${trackedId}`, patch)
      if (res?.repo) {
        setTrackedRepos((prev) => prev.map((r) => (r.id === trackedId ? res.repo : r)))
      }
    },
    [],
  )

  const deleteTrackedRepo = useCallback(async (trackedId: number) => {
    await apiSend('DELETE', `/api/tracking/repos/${trackedId}`)
    setTrackedRepos((prev) => prev.filter((r) => r.id !== trackedId))
  }, [])

  const refreshTrackedReleases = useCallback(async () => {
    setIsRefreshingTracked(true)
    setBanner(null)
    try {
      const res = await apiSend<{
        results: { processed: number; successful: number; failed: number; errors: Array<{ error: string }> }
      }>('POST', '/api/tracking/refresh', { force: true })
      const list = await apiGet<{ repos: TrackedRepository[] }>('/api/tracking/repos')
      setTrackedRepos(list.repos || [])
      if (res?.results?.failed > 0) {
        setBanner({
          kind: 'error',
          text: `Refreshed ${res.results.successful} of ${res.results.processed} tracked repos (${res.results.errors[0]?.error || 'check card errors'}).`,
        })
      }
    } catch (err) {
      reportError(err, 'Failed to refresh tracked releases')
    } finally {
      setIsRefreshingTracked(false)
    }
  }, [reportError])

  const exportJson = useCallback(async () => {
    try {
      const payload = await apiGet<unknown>('/api/export')
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `my-gitstars-backup-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      reportError(err, 'Failed to export backup')
    }
  }, [reportError])

  const importJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text()
        const parsed = JSON.parse(text)
        await apiSend('POST', '/api/import', parsed)
        setBanner({ kind: 'info', text: 'Imported tags and notes from JSON backup.' })
        await loadAllData()
      } catch (err) {
        reportError(err, 'Failed to import JSON backup')
      }
    },
    [loadAllData, reportError],
  )

  const logout = useCallback(async () => {
    try {
      await apiSend('POST', '/auth/logout')
    } finally {
      window.location.replace('/')
    }
  }, [])

  const updateEvaluation = useCallback((item: WorkbenchCardItem, evaluation: ReleaseEvaluation) => {
    if (item.kind === 'stars') {
      setEvaluations((prev) => ({ ...prev, [item.id]: evaluation }))
    } else {
      setTrackedRepos((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, ...evaluation } : r)),
      )
    }
  }, [])

  return {
    user,
    repositories,
    evaluations,
    trackedRepos,
    stats,
    syncStatus,
    isLoading,
    isSyncing,
    isRefreshingTracked,
    banner,
    setBanner,
    reportError,
    startSync,
    addTag,
    removeTag,
    saveNotes,
    updateStarVersion,
    bulkTagStars,
    renameGlobalTag,
    deleteGlobalTag,
    pruneUnfollowed,
    addTrackedRepo,
    updateTrackedMeta,
    deleteTrackedRepo,
    refreshTrackedReleases,
    exportJson,
    importJsonFile,
    logout,
    updateEvaluation,
  }
}
