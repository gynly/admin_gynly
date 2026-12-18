'use client'

import { useState, useEffect, useRef } from 'react'
import TopBar from '@/app/components/TopBar'
import Sidebar from '@/app/components/Sidebar'
import {
  RefreshCw,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  Play,
  Square,
  AlertTriangle,
  Film,
  Check,
} from 'lucide-react'

interface VideoItem {
  id: number
  title: string
  video_url: string
  thumbnail_url?: string | null
  tags?: string | null
  created_at: string
}

interface HostApiItem {
  host_type: string
  label: string
  is_active: boolean
}

interface ServerStatusItem {
  url: string
  hostType: string
  filecode: string
  active: boolean | null
  statusText: string
}

interface ReconcileJobUI {
  status: 'idle' | 'queued' | 'in_progress' | 'done' | 'error'
  stepName: string
  htmlUrl?: string
  error?: string
}

const HOST_COLORS: Record<string, { short: string; badgeCls: string; borderCls: string }> = {
  vidara: {
    short: 'Vd',
    badgeCls: 'bg-[#F97316] text-white',
    borderCls: 'border-[#F97316]/50',
  },
  byse: {
    short: 'By',
    badgeCls: 'bg-[#3B82F6] text-white',
    borderCls: 'border-[#3B82F6]/50',
  },
  voe: {
    short: 'Vo',
    badgeCls: 'bg-[#06B6D4] text-white',
    borderCls: 'border-[#06B6D4]/50',
  },
  dood: {
    short: 'Dd',
    badgeCls: 'bg-[#EAB308] text-slate-950',
    borderCls: 'border-[#EAB308]/50',
  },
  lulu: {
    short: 'Lu',
    badgeCls: 'bg-[#EC4899] text-white',
    borderCls: 'border-[#EC4899]/50',
  },
}

function getHostRank(hostType: string): number {
  const order = ['vidara', 'byse', 'voe', 'dood', 'lulu']
  const idx = order.indexOf(hostType.toLowerCase())
  return idx === -1 ? 99 : idx
}

export default function ReconcilePage() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [videos, setVideos] = useState<VideoItem[]>([])
  const [activeHosts, setActiveHosts] = useState<string[]>([])
  const [selectedTargetHosts, setSelectedTargetHosts] = useState<string[]>([])
  const [statusMap, setStatusMap] = useState<Record<number, ServerStatusItem[]>>({})

  const [loadingVideos, setLoadingVideos] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [scanProgress, setScanProgress] = useState({ done: 0, total: 0 })

  const [concurrency, setConcurrency] = useState<1 | 2>(2)
  const [isReconciling, setIsReconciling] = useState(false)
  const [jobStates, setJobStates] = useState<Record<number, ReconcileJobUI>>({})
  const [reconcileSummary, setReconcileSummary] = useState<string | null>(null)

  const stopRequestedRef = useRef(false)
  const scanAbortRef = useRef(false)

  const scanAllPublished = async (videoList: VideoItem[], force = false) => {
    if (videoList.length === 0) return
    scanAbortRef.current = false
    setScanning(true)
    setScanProgress({ done: 0, total: videoList.length })

    const CHUNK = 10
    for (let i = 0; i < videoList.length; i += CHUNK) {
      if (scanAbortRef.current) break
      const slice = videoList.slice(i, i + CHUNK).map((v) => ({
        id: v.id,
        video_url: v.video_url,
      }))
      try {
        const res = await fetch('/api/video-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'batch_check', items: slice, force }),
        })
        if (res.ok) {
          const data = await res.json()
          if (data?.results) {
            setStatusMap((prev) => ({ ...prev, ...data.results }))
          }
        }
      } catch {
        // continue
      }
      setScanProgress({
        done: Math.min(i + CHUNK, videoList.length),
        total: videoList.length,
      })
    }

    setScanning(false)
  }

  const loadDataAndScan = async (forceScan = false) => {
    setLoadingVideos(true)
    setReconcileSummary(null)
    try {
      const [vidRes, apiRes] = await Promise.all([
        fetch('/api/videos'),
        fetch('/api/host-apis'),
      ])
      const vidData = await vidRes.json()
      const apiData = await apiRes.json()

      let loadedVideos: VideoItem[] = []
      if (Array.isArray(vidData)) {
        loadedVideos = vidData
        setVideos(vidData)
      }

      if (Array.isArray(apiData)) {
        const hosts = Array.from(
          new Set(
            (apiData as HostApiItem[])
              .filter((a) => a.is_active && a.host_type && a.host_type.toLowerCase() !== 'myvidster')
              .map((a) => a.host_type.toLowerCase())
          )
        ).sort((a, b) => getHostRank(a) - getHostRank(b))
        setActiveHosts(hosts)
        setSelectedTargetHosts((prev) => (prev.length === 0 ? hosts : prev))
      }

      setLoadingVideos(false)
      if (loadedVideos.length > 0) {
        await scanAllPublished(loadedVideos, forceScan)
      }
    } catch {
      setLoadingVideos(false)
    }
  }

  useEffect(() => {
    loadDataAndScan(false)
    return () => {
      scanAbortRef.current = true
      stopRequestedRef.current = true
    }
  }, [])

  const toggleTargetHost = (host: string) => {
    if (isReconciling) return
    setSelectedTargetHosts((prev) =>
      prev.includes(host) ? prev.filter((h) => h !== host) : [...prev, host]
    )
  }

  // Compute live counts per host from PUBLISHED videos only
  const hostStats = activeHosts.map((host) => {
    let liveCount = 0
    let missingCount = 0

    for (const v of videos) {
      const servers = statusMap[v.id]
      if (!servers) continue
      const isLive = servers.some(
        (s) => s.hostType.toLowerCase() === host && s.active === true
      )
      if (isLive) {
        liveCount++
      } else {
        missingCount++
      }
    }

    return { host, liveCount, missingCount }
  })

  // Build list of published videos missing at least 1 selected target host (and having at least 1 live source)
  interface QueueItem {
    video: VideoItem
    activeUrls: string[]
    activeSources: string[]
    missingTargets: string[]
  }

  const reconcileQueue: QueueItem[] = []
  let unrecoverableCount = 0

  for (const v of videos) {
    const servers = statusMap[v.id]
    if (!servers) continue

    const activeSrvs = servers.filter((s) => s.active === true)
    if (activeSrvs.length === 0) {
      unrecoverableCount++
      continue
    }

    const activeTypeSet = new Set(activeSrvs.map((s) => s.hostType.toLowerCase()))
    const missingTargets = selectedTargetHosts.filter((t) => !activeTypeSet.has(t))

    if (missingTargets.length > 0) {
      reconcileQueue.push({
        video: v,
        activeUrls: activeSrvs.map((s) => s.url),
        activeSources: Array.from(activeTypeSet),
        missingTargets,
      })
    }
  }

  const filteredQueue = reconcileQueue.filter(
    (item) =>
      !searchQuery ||
      item.video.title?.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

  const processSingleQueueItem = async (item: QueueItem): Promise<boolean> => {
    const vidId = item.video.id

    setJobStates((prev) => ({
      ...prev,
      [vidId]: { status: 'queued', stepName: 'Dispatching to GitHub Runner...' },
    }))

    try {
      const dispatchRes = await fetch('/api/relay-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: vidId,
          sourceUrls: item.activeUrls.join(','),
          targetHostType: item.missingTargets.join(','),
          title: item.video.title,
        }),
      })
      const dispatchData = await dispatchRes.json()

      if (!dispatchRes.ok || !dispatchData.jobTag) {
        setJobStates((prev) => ({
          ...prev,
          [vidId]: {
            status: 'error',
            stepName: 'Dispatch failed',
            error: dispatchData?.error || 'Failed to dispatch GitHub workflow',
          },
        }))
        return false
      }

      const jobTag = dispatchData.jobTag

      // Poll until GitHub run completes or user cancels
      while (!stopRequestedRef.current) {
        await sleep(5000)
        if (stopRequestedRef.current) break

        try {
          const pollRes = await fetch(
            `/api/relay-upload?jobTag=${encodeURIComponent(jobTag)}&videoId=${vidId}`
          )
          if (!pollRes.ok) continue
          const pollData = await pollRes.json()

          setJobStates((prev) => ({
            ...prev,
            [vidId]: {
              status: pollData.status === 'completed'
                ? pollData.conclusion === 'success'
                  ? 'done'
                  : 'error'
                : pollData.status === 'in_progress'
                ? 'in_progress'
                : 'queued',
              stepName: pollData.stepName || 'Running...',
              htmlUrl: pollData.htmlUrl || prev[vidId]?.htmlUrl,
              error:
                pollData.status === 'completed' && pollData.conclusion !== 'success'
                  ? `Runner ended with: ${pollData.conclusion || 'failure'}`
                  : undefined,
            },
          }))

          if (pollData.status === 'completed') {
            if (pollData.updatedVideoUrl) {
              // Refresh this video's live status immediately so Host Blocks climb live
              const checkRes = await fetch('/api/video-status', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'batch_check',
                  items: [{ id: vidId, video_url: pollData.updatedVideoUrl }],
                  force: true,
                }),
              })
              if (checkRes.ok) {
                const checkData = await checkRes.json()
                if (checkData?.results) {
                  setStatusMap((prev) => ({ ...prev, ...checkData.results }))
                }
              }
              setVideos((prev) =>
                prev.map((v) =>
                  v.id === vidId ? { ...v, video_url: pollData.updatedVideoUrl } : v
                )
              )
            }
            return pollData.conclusion === 'success'
          }
        } catch {
          // keep polling
        }
      }

      return false
    } catch (err) {
      setJobStates((prev) => ({
        ...prev,
        [vidId]: {
          status: 'error',
          stepName: 'Error',
          error: err instanceof Error ? err.message : 'Failed',
        },
      }))
      return false
    }
  }

  const handleStartReconcile = async () => {
    if (reconcileQueue.length === 0 || isReconciling) return

    stopRequestedRef.current = false
    setIsReconciling(true)
    setReconcileSummary(null)

    const itemsSnapshot = [...reconcileQueue]
    let cursor = 0
    let okCount = 0
    let failCount = 0

    const worker = async () => {
      while (!stopRequestedRef.current) {
        const idx = cursor++
        if (idx >= itemsSnapshot.length) break
        const ok = await processSingleQueueItem(itemsSnapshot[idx])
        if (ok) okCount++
        else if (!stopRequestedRef.current) failCount++
      }
    }

    const workers = Array.from({ length: Math.min(concurrency, itemsSnapshot.length) }, () =>
      worker()
    )
    await Promise.all(workers)

    setIsReconciling(false)
    setReconcileSummary(
      stopRequestedRef.current
        ? `Stopped reconcile. ${okCount} video(s) synced so far.`
        : `Reconcile complete! ${okCount} succeeded${failCount > 0 ? `, ${failCount} failed` : ''}.`
    )
  }

  const handleStopReconcile = () => {
    stopRequestedRef.current = true
    setIsReconciling(false)
  }

  const totalLiveSlots = hostStats.reduce((sum, h) => sum + h.liveCount, 0)
  const targetSlots = videos.length * selectedTargetHosts.length

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#0B0E14] pb-24 transition-colors">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <main className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 flex-1 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <RefreshCw className={`w-5 h-5 text-[#EE6C4D] ${isReconciling ? 'animate-spin' : ''}`} />
              Reconcile Hosts
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Syncs published videos only ({videos.length} published) until all selected hosts are even
            </p>
          </div>

          <button
            type="button"
            disabled={loadingVideos || scanning || isReconciling}
            onClick={() => loadDataAndScan(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin text-[#EE6C4D]' : ''}`} />
            {scanning ? `${scanProgress.done}/${scanProgress.total}` : 'Re-scan'}
          </button>
        </div>

        {/* Scanning Bar */}
        {(loadingVideos || scanning) && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#121826] border border-slate-200 dark:border-white/10 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-zinc-300">
              <span className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#EE6C4D]" />
                {loadingVideos
                  ? 'Loading published videos...'
                  : `Checking live host status (${scanProgress.done} / ${scanProgress.total})...`}
              </span>
              {scanProgress.total > 0 && (
                <span>{Math.round((scanProgress.done / scanProgress.total) * 100)}%</span>
              )}
            </div>
            {scanProgress.total > 0 && (
              <div className="w-full h-1.5 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#EE6C4D] transition-all duration-300"
                  style={{ width: `${Math.round((scanProgress.done / scanProgress.total) * 100)}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* Host Blocks */}
        {activeHosts.length === 0 && !loadingVideos ? (
          <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-white/15 text-center text-xs text-slate-500 dark:text-zinc-400">
            No active video hosts found. Add Vidara, Byse, VOE, or DoodStream in <strong>API Credentials</strong> first.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {hostStats.map((st) => {
              const style = HOST_COLORS[st.host] || {
                short: st.host.slice(0, 2).toUpperCase(),
                badgeCls: 'bg-violet-600 text-white',
                borderCls: 'border-violet-500/50',
              }
              const isSelected = selectedTargetHosts.includes(st.host)

              return (
                <button
                  key={st.host}
                  type="button"
                  disabled={isReconciling}
                  onClick={() => toggleTargetHost(st.host)}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer disabled:cursor-default ${
                    isSelected
                      ? `bg-white dark:bg-[#121826] ${style.borderCls} shadow-xs`
                      : 'bg-slate-50 dark:bg-[#161920]/60 border-slate-200 dark:border-white/10 opacity-55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-extrabold ${style.badgeCls}`}
                      >
                        {style.short}
                      </span>
                      <span className="text-xs font-extrabold uppercase text-slate-900 dark:text-white">
                        {st.host}
                      </span>
                    </div>

                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center border ${
                        isSelected
                          ? 'bg-[#EE6C4D] border-[#EE6C4D] text-white'
                          : 'border-slate-300 dark:border-white/20 text-transparent'
                      }`}
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </span>
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    <span className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
                      {st.liveCount}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                      live videos
                    </span>
                  </div>

                  <p className="text-[10.5px] text-slate-400 dark:text-zinc-500 mt-0.5">
                    {st.missingCount} missing / dead
                  </p>
                </button>
              )
            })}
          </div>
        )}

        {/* Summary & Warning */}
        {!loadingVideos && !scanning && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-[#121826] border border-slate-200 dark:border-white/10 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 dark:text-zinc-300">
              <span>
                <strong>{reconcileQueue.length}</strong> video(s) need sync
              </span>
              <span className="text-slate-300 dark:text-zinc-700">•</span>
              <span>
                Coverage: <strong>{totalLiveSlots}</strong> / {targetSlots || videos.length} host slots
              </span>
            </div>

            {unrecoverableCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5" />
                {unrecoverableCount} unrecoverable (all hosts dead)
              </span>
            )}
          </div>
        )}

        {reconcileSummary && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {reconcileSummary}
          </div>
        )}

        {/* Queue List */}
        {!loadingVideos && (
          <div className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Videos Missing Target Hosts ({filteredQueue.length})
            </h2>

            {filteredQueue.length === 0 && !scanning ? (
              <div className="p-10 rounded-2xl border border-dashed border-slate-200 dark:border-white/15 text-center space-y-1">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <p className="text-xs font-bold text-slate-800 dark:text-white">
                  All recoverable published videos are synced & even!
                </p>
                <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                  Every selected host has a live copy of your recoverable published videos.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[52vh] overflow-y-auto modern-scroll pr-1">
                {filteredQueue.map((item) => {
                  const job = jobStates[item.video.id]

                  return (
                    <div
                      key={item.video.id}
                      className="bg-white dark:bg-[#121826] border border-slate-200 dark:border-white/10 rounded-xl p-2.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-16 aspect-video rounded bg-slate-100 dark:bg-[#161920] overflow-hidden shrink-0">
                          {item.video.thumbnail_url ? (
                            <img
                              src={item.video.thumbnail_url}
                              alt={item.video.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-400">
                              <Film className="w-4 h-4 opacity-50" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {item.video.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-1 mt-1 text-[10px]">
                            <span className="text-slate-400 dark:text-zinc-500">
                              From: {item.activeSources.map((s) => s.toUpperCase()).join(', ')}
                            </span>
                            <span className="text-slate-300 dark:text-zinc-700">→</span>
                            <span className="font-bold text-[#EE6C4D]">
                              Needs: {item.missingTargets.map((t) => t.toUpperCase()).join(', ')}
                            </span>
                          </div>
                          {job && (
                            <p className="text-[10px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                              {job.error || job.stepName}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {job?.htmlUrl && (
                          <a
                            href={job.htmlUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#161D2C] text-slate-600 dark:text-zinc-300 hover:text-[#EE6C4D]"
                            title="View GitHub Run Log"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}

                        {job?.status === 'done' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10.5px] font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Done
                          </span>
                        ) : job?.status === 'error' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-400 text-[10.5px] font-bold">
                            <XCircle className="w-3.5 h-3.5" /> Failed
                          </span>
                        ) : job?.status === 'queued' || job?.status === 'in_progress' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10.5px] font-bold">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            {job.status === 'queued' ? 'Queued' : 'Running'}
                          </span>
                        ) : (
                          <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#161D2C] text-slate-500 dark:text-zinc-400 text-[10.5px] font-semibold">
                            Pending
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Bottom Sticky Reconcile Action Bar */}
      <div className="fixed bottom-4 inset-x-0 z-40 px-3 flex justify-center">
        <div className="bg-[#182238] dark:bg-[#121826] border border-transparent dark:border-white/15 text-white rounded-2xl shadow-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 max-w-xl w-full">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-slate-300 hidden sm:inline">Speed:</span>
            <div className="inline-flex bg-white/10 rounded-lg p-0.5">
              <button
                type="button"
                disabled={isReconciling}
                onClick={() => setConcurrency(1)}
                className={`px-2 py-1 rounded-md text-[10.5px] font-bold cursor-pointer ${
                  concurrency === 1 ? 'bg-[#EE6C4D] text-white' : 'text-slate-300'
                }`}
              >
                1x
              </button>
              <button
                type="button"
                disabled={isReconciling}
                onClick={() => setConcurrency(2)}
                className={`px-2 py-1 rounded-md text-[10.5px] font-bold cursor-pointer ${
                  concurrency === 2 ? 'bg-[#EE6C4D] text-white' : 'text-slate-300'
                }`}
              >
                2x
              </button>
            </div>
          </div>

          {isReconciling ? (
            <button
              type="button"
              onClick={handleStopReconcile}
              className="flex-1 py-2 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop Reconcile
            </button>
          ) : (
            <button
              type="button"
              disabled={loadingVideos || scanning || reconcileQueue.length === 0 || selectedTargetHosts.length === 0}
              onClick={handleStartReconcile}
              className="flex-1 py-2 px-4 rounded-xl bg-[#EE6C4D] hover:opacity-90 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Reconcile Now ({reconcileQueue.length} video{reconcileQueue.length === 1 ? '' : 's'})
            </button>
          )}
        </div>
      </div>
    </div>
  )
}