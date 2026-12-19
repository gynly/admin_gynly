'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import TopBar from '@/app/components/TopBar'
import Sidebar from '@/app/components/Sidebar'
import {
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  ExternalLink,
  Play,
  Square,
  Plus,
  Film,
  Check,
  Zap,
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
  id: number
  label: string
  host_type: string
  is_active: boolean
}

interface ServerStatusItem {
  url: string
  hostType: string
  filecode: string
  active: boolean | null
  statusText: string
}

interface ReconcileJobState {
  status: 'pending' | 'dispatching' | 'queued' | 'in_progress' | 'done' | 'error'
  stepName: string
  htmlUrl?: string
}

interface PendingRunnerJob {
  jobTag: string
  videoId: number
  syncedViaRemote: string[]
  runnerTargets: string[]
  latestVideoUrl: string
}

const KNOWN_HOST_STYLES: Record<string, { short: string; badgeCls: string; accentColor: string }> = {
  vidara: {
    short: 'Vd',
    badgeCls: 'bg-[#F97316] text-white',
    accentColor: 'rgba(249, 115, 22, 0.55)',
  },
  byse: {
    short: 'By',
    badgeCls: 'bg-[#3B82F6] text-white',
    accentColor: 'rgba(59, 130, 246, 0.55)',
  },
  voe: {
    short: 'Vo',
    badgeCls: 'bg-[#06B6D4] text-slate-950',
    accentColor: 'rgba(61, 243, 255, 0.55)',
  },
  filehost: {
    short: 'Fh',
    badgeCls: 'bg-[#10B981] text-slate-950',
    accentColor: 'rgba(16, 185, 129, 0.55)',
  },
  dood: {
    short: 'Dd',
    badgeCls: 'bg-[#EAB308] text-slate-950',
    accentColor: 'rgba(234, 179, 8, 0.55)',
  },
  lulu: {
    short: 'Lu',
    badgeCls: 'bg-[#EC4899] text-white',
    accentColor: 'rgba(255, 62, 200, 0.55)',
  },
}

const FALLBACK_PALETTE = [
  { badgeCls: 'bg-violet-600 text-white', accentColor: 'rgba(139, 92, 246, 0.55)' },
  { badgeCls: 'bg-rose-600 text-white', accentColor: 'rgba(244, 63, 94, 0.55)' },
  { badgeCls: 'bg-teal-500 text-slate-950', accentColor: 'rgba(20, 184, 166, 0.55)' },
  { badgeCls: 'bg-indigo-600 text-white', accentColor: 'rgba(99, 102, 241, 0.55)' },
]

function getHostVisual(hostType: string) {
  const clean = hostType.toLowerCase().trim()
  if (KNOWN_HOST_STYLES[clean]) return KNOWN_HOST_STYLES[clean]

  let hash = 0
  for (let i = 0; i < clean.length; i++) {
    hash = clean.charCodeAt(i) + ((hash << 5) - hash)
  }
  const palette = FALLBACK_PALETTE[Math.abs(hash) % FALLBACK_PALETTE.length]
  return {
    short: clean.slice(0, 2).toUpperCase(),
    badgeCls: palette.badgeCls,
    accentColor: palette.accentColor,
  }
}

function getHostOrderRank(hostType: string): number {
  const order = ['vidara', 'byse', 'voe', 'filehost', 'dood', 'lulu']
  const idx = order.indexOf(hostType.toLowerCase())
  return idx === -1 ? 99 : idx
}

function buildVerifiedJobState(
  requestedTargets: string[],
  liveServers: ServerStatusItem[],
  fallbackSuccessTargets: string[],
  htmlUrl?: string
): ReconcileJobState {
  const uniqueTargets = Array.from(new Set(requestedTargets.map((t) => t.toLowerCase())))
  let trulySynced: string[] = []

  if (liveServers.length > 0) {
    trulySynced = uniqueTargets.filter((t) =>
      liveServers.some((s) => s.hostType.toLowerCase() === t && s.active === true)
    )
  } else {
    trulySynced = uniqueTargets.filter((t) => fallbackSuccessTargets.includes(t))
  }

  const trulyFailed = uniqueTargets.filter((t) => !trulySynced.includes(t))

  if (trulyFailed.length === 0 && trulySynced.length > 0) {
    return {
      status: 'done',
      stepName: `Synced (${trulySynced.join(', ').toUpperCase()})`,
      htmlUrl,
    }
  }

  if (trulySynced.length > 0 && trulyFailed.length > 0) {
    return {
      status: 'error',
      stepName: `Synced: ${trulySynced.join(', ').toUpperCase()} • Failed: ${trulyFailed.join(', ').toUpperCase()}`,
      htmlUrl,
    }
  }

  return {
    status: 'error',
    stepName: `Failed (${trulyFailed.join(', ').toUpperCase()})`,
    htmlUrl,
  }
}

export default function ReconcilePage() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [videos, setVideos] = useState<VideoItem[]>([])
  const [activeHosts, setActiveHosts] = useState<string[]>([])
  const [selectedTargetHosts, setSelectedTargetHosts] = useState<string[]>([])
  const [statusMap, setStatusMap] = useState<Record<number, ServerStatusItem[]>>({})

  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [scanProgress, setScanProgress] = useState({ done: 0, total: 0 })

  const [dispatchMode, setDispatchMode] = useState<'bulk' | 5 | 2>('bulk')
  const [isDispatching, setIsDispatching] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)
  const [jobStates, setJobStates] = useState<Record<number, ReconcileJobState>>({})
  const [pendingRunnerCount, setPendingRunnerCount] = useState(0)
  const [reconcileSummary, setReconcileSummary] = useState<{ done: number; total: number } | null>(null)

  const stopRequestedRef = useRef(false)
  const pendingRunnerJobsRef = useRef<Record<string, PendingRunnerJob>>({})
  const completedIdsRef = useRef<Set<number>>(new Set())
  const totalTasksRef = useRef(0)
  const isDispatchingRef = useRef(false)
  const pollingBusyRef = useRef(false)

  const runFullScan = async (
    videoList: VideoItem[],
    force = false,
    hostsList: string[] = activeHosts
  ) => {
    if (videoList.length === 0) return
    setScanning(true)
    setScanProgress({ done: 0, total: videoList.length })

    const localResults: Record<number, ServerStatusItem[]> = {}
    const CHUNK_SIZE = 5

    for (let i = 0; i < videoList.length; i += CHUNK_SIZE) {
      const chunk = videoList.slice(i, i + CHUNK_SIZE).map((v) => ({
        id: v.id,
        video_url: v.video_url,
      }))
      try {
        const res = await fetch('/api/video-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'batch_check', items: chunk, force }),
        })
        if (res.ok) {
          const data = await res.json()
          if (data?.results) {
            Object.assign(localResults, data.results)
            setStatusMap((prev) => ({ ...prev, ...data.results }))
          }
        }
      } catch {
        // continue
      }
      setScanProgress({ done: Math.min(i + CHUNK_SIZE, videoList.length), total: videoList.length })
      if (i + CHUNK_SIZE < videoList.length) {
        await new Promise((r) => setTimeout(r, 200))
      }
    }

    // Retry any transient Unreachable servers once with smaller chunk size
    const activeHostSet = new Set(hostsList.map((h) => h.toLowerCase()))
    const retryVideos = videoList.filter((v) => {
      const srvs = localResults[v.id]
      if (!srvs) return true
      return srvs.some(
        (s) =>
          s.active === null &&
          s.statusText === 'Unreachable' &&
          activeHostSet.has(s.hostType.toLowerCase())
      )
    })

    if (retryVideos.length > 0) {
      for (let i = 0; i < retryVideos.length; i += 2) {
        const chunk = retryVideos.slice(i, i + 2).map((v) => ({
          id: v.id,
          video_url: v.video_url,
        }))
        try {
          const res = await fetch('/api/video-status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'batch_check', items: chunk, force: true }),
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
        await new Promise((r) => setTimeout(r, 350))
      }
    }

    setScanning(false)
  }

  const loadData = async (forceRescan = false) => {
    setLoading(true)
    try {
      const [vidRes, apiRes] = await Promise.all([
        fetch('/api/videos'),
        fetch('/api/host-apis'),
      ])

      let loadedVideos: VideoItem[] = []
      if (vidRes.ok) {
        const vData = await vidRes.json()
        if (Array.isArray(vData)) {
          loadedVideos = vData
          setVideos(vData)
        }
      }

      let hosts: string[] = []
      if (apiRes.ok) {
        const aData = await apiRes.json()
        if (Array.isArray(aData)) {
          hosts = Array.from(
            new Set(
              (aData as HostApiItem[])
                .filter(
                  (a) =>
                    a.is_active &&
                    a.host_type &&
                    a.host_type.toLowerCase() !== 'myvidster'
                )
                .map((a) => a.host_type.toLowerCase().trim())
            )
          ).sort((a, b) => getHostOrderRank(a) - getHostOrderRank(b))

          setActiveHosts(hosts)
          setSelectedTargetHosts((prev) =>
            prev.length > 0 ? prev.filter((h) => hosts.includes(h)) : hosts
          )
        }
      }

      setLoading(false)
      if (loadedVideos.length > 0) {
        runFullScan(loadedVideos, forceRescan, hosts)
      }
    } catch {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData(false)
  }, [])

  const toggleTargetHost = (hostType: string) => {
    if (isReconciling) return
    setSelectedTargetHosts((prev) =>
      prev.includes(hostType) ? prev.filter((h) => h !== hostType) : [...prev, hostType]
    )
  }

  const hostStats = activeHosts.map((hostType) => {
    let liveCount = 0
    let missingRecoverableCount = 0

    for (const v of videos) {
      const servers = statusMap[v.id]
      if (!servers) continue
      const isLiveOnHost = servers.some(
        (s) => s.hostType.toLowerCase() === hostType && s.active === true
      )
      const isUnreachableOnHost = servers.some(
        (s) =>
          s.hostType.toLowerCase() === hostType &&
          s.active === null &&
          s.statusText === 'Unreachable'
      )
      const hasAnyLiveSource = servers.some((s) => s.active === true)

      if (isLiveOnHost) {
        liveCount++
      } else if (!isUnreachableOnHost && hasAnyLiveSource) {
        missingRecoverableCount++
      }
    }

    return {
      hostType,
      liveCount,
      missingRecoverableCount,
    }
  })

  let unrecoverableCount = 0
  let unverifiedCount = 0
  const reconcileQueue: {
    video: VideoItem
    activeUrls: string[]
    activeLabels: string[]
    missingTargets: string[]
  }[] = []

  for (const v of videos) {
    const servers = statusMap[v.id]
    if (!servers) continue

    const activeSrvs = servers.filter((s) => s.active === true)
    if (activeSrvs.length === 0) {
      if (servers.length > 0 && servers.every((s) => s.active === false)) {
        unrecoverableCount++
      }
      continue
    }

    const liveSet = new Set(activeSrvs.map((s) => s.hostType.toLowerCase()))
    const unverifiedSet = new Set(
      servers
        .filter((s) => s.active === null && s.statusText === 'Unreachable')
        .map((s) => s.hostType.toLowerCase())
    )

    if (selectedTargetHosts.some((t) => unverifiedSet.has(t))) {
      unverifiedCount++
    }

    const missingTargets = selectedTargetHosts.filter(
      (t) => !liveSet.has(t) && !unverifiedSet.has(t)
    )

    if (missingTargets.length > 0) {
      reconcileQueue.push({
        video: v,
        activeUrls: activeSrvs.map((s) => s.url),
        activeLabels: Array.from(new Set(activeSrvs.map((s) => s.hostType.toUpperCase()))),
        missingTargets,
      })
    }
  }

  const filteredQueue = reconcileQueue.filter((item) => {
    if (!searchQuery) return true
    const q = searchQuery.toLowerCase()
    return (
      item.video.title.toLowerCase().includes(q) ||
      item.missingTargets.some((t) => t.includes(q)) ||
      item.activeLabels.some((l) => l.toLowerCase().includes(q))
    )
  })

  const refreshVideoStatus = async (vidId: number, videoUrl: string): Promise<ServerStatusItem[]> => {
    try {
      const checkRes = await fetch('/api/video-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'batch_check',
          items: [{ id: vidId, video_url: videoUrl }],
          force: true,
        }),
      })
      if (checkRes.ok) {
        const checkData = await checkRes.json()
        const servers = checkData?.results?.[vidId]
        if (Array.isArray(servers)) {
          setStatusMap((prev) => ({ ...prev, [vidId]: servers }))
          return servers
        }
      }
    } catch {
      // ignore
    }
    return []
  }

  const markTaskFinished = (vidId: number) => {
    completedIdsRef.current.add(vidId)
    setReconcileSummary({
      done: completedIdsRef.current.size,
      total: totalTasksRef.current,
    })
  }

  // Single Batch Poller for ALL dispatched GitHub Runner jobs
  useEffect(() => {
    if (!isReconciling || pendingRunnerCount === 0) return

    const timer = setInterval(async () => {
      if (pollingBusyRef.current) return
      const entries = Object.values(pendingRunnerJobsRef.current)
      if (entries.length === 0) return

      pollingBusyRef.current = true
      try {
        const res = await fetch('/api/relay-upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'batch_status',
            jobs: entries.map((e) => ({ jobTag: e.jobTag, videoId: e.videoId })),
          }),
        })

        if (!res.ok) {
          pollingBusyRef.current = false
          return
        }
        const data = await res.json()
        const results = data?.results || {}

        const completedBatch: {
          job: PendingRunnerJob
          conclusion: string | null
          htmlUrl?: string
          nextUrl: string
        }[] = []

        for (const job of entries) {
          const r = results[job.jobTag]
          if (!r) continue

          if (r.status !== 'completed') {
            setJobStates((prev) => ({
              ...prev,
              [job.videoId]: {
                status: r.status === 'in_progress' ? 'in_progress' : 'queued',
                stepName: r.stepName || 'Running relay...',
                htmlUrl: r.htmlUrl,
              },
            }))
            continue
          }

          delete pendingRunnerJobsRef.current[job.jobTag]
          const nextUrl = r.updatedVideoUrl || job.latestVideoUrl
          if (r.updatedVideoUrl) {
            setVideos((prev) =>
              prev.map((v) =>
                v.id === job.videoId ? { ...v, video_url: r.updatedVideoUrl } : v
              )
            )
          }

          completedBatch.push({
            job,
            conclusion: r.conclusion,
            htmlUrl: r.htmlUrl,
            nextUrl,
          })
        }

        if (completedBatch.length > 0) {
          setPendingRunnerCount(Object.keys(pendingRunnerJobsRef.current).length)

          await Promise.all(
            completedBatch.map(async ({ job, conclusion, htmlUrl, nextUrl }) => {
              const liveServers = await refreshVideoStatus(job.videoId, nextUrl)
              const requestedTargets = [...job.syncedViaRemote, ...job.runnerTargets]
              const fallbackSuccess =
                conclusion === 'success'
                  ? [...job.syncedViaRemote, ...job.runnerTargets]
                  : job.syncedViaRemote

              const verifiedState = buildVerifiedJobState(
                requestedTargets,
                liveServers,
                fallbackSuccess,
                htmlUrl
              )

              setJobStates((prev) => ({
                ...prev,
                [job.videoId]: verifiedState,
              }))
              markTaskFinished(job.videoId)
            })
          )

          const remaining = Object.keys(pendingRunnerJobsRef.current).length
          setPendingRunnerCount(remaining)
          if (remaining === 0 && !isDispatchingRef.current) {
            setIsReconciling(false)
          }
        }
      } catch {
        // retry next tick
      } finally {
        pollingBusyRef.current = false
      }
    }, 6000)

    return () => clearInterval(timer)
  }, [isReconciling, pendingRunnerCount])

  // Step 1 (Remote Upload) + Non-blocking Step 2 Dispatch (GitHub Runner)
  const dispatchSingleReconcileTask = async (task: {
    video: VideoItem
    sourceUrls: string
    targetHosts: string[]
  }) => {
    const vidId = task.video.id
    let latestVideoUrl = task.video.video_url
    const syncedViaRemote: string[] = []
    const remainingRunnerTargets: string[] = []

    for (const targetHost of task.targetHosts) {
      if (stopRequestedRef.current) {
        remainingRunnerTargets.push(targetHost)
        continue
      }

      setJobStates((prev) => ({
        ...prev,
        [vidId]: {
          status: 'in_progress',
          stepName:
            targetHost === 'voe' || targetHost === 'vidara'
              ? `Preparing download for ${targetHost.toUpperCase()}...`
              : `Step 1: Remote upload to ${targetHost.toUpperCase()}...`,
        },
      }))

      try {
        const step1Res = await fetch('/api/video-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: vidId,
            sourceUrls: task.sourceUrls,
            targetHostType: targetHost,
            title: task.video.title,
          }),
        })
        const step1Data = await step1Res.json().catch(() => ({}))

        if (step1Res.ok && step1Data?.newEmbedUrl) {
          syncedViaRemote.push(targetHost)
          if (step1Data.updatedVideoUrl) {
            latestVideoUrl = step1Data.updatedVideoUrl
            setVideos((prev) =>
              prev.map((v) => (v.id === vidId ? { ...v, video_url: latestVideoUrl } : v))
            )
          }
          continue
        }

        if (step1Res.ok && step1Data?.pendingTransfer && step1Data?.transferCode) {
          const transferCode = String(step1Data.transferCode)
          let resolvedViaPoll = false

          for (let attempt = 0; attempt < 12; attempt++) {
            if (stopRequestedRef.current) break
            await new Promise((r) => setTimeout(r, 3000))
            const pollParams = new URLSearchParams({
              checkUpload: '1',
              hostType: targetHost,
              filecode: transferCode,
              title: task.video.title,
            })
            const pollRes = await fetch(`/api/video-status?${pollParams.toString()}`).catch(() => null)
            if (!pollRes || !pollRes.ok) continue

            const pollData = await pollRes.json().catch(() => ({}))
            if (pollData.failed) break

            setJobStates((prev) => ({
              ...prev,
              [vidId]: {
                status: 'in_progress',
                stepName: `Step 1: ${targetHost.toUpperCase()} transferring (${pollData.progress || 0}%)...`,
              },
            }))

            if (pollData.embedUrl && pollData.filecode && !/^ru[a-z0-9_-]+$/i.test(pollData.filecode) && !pollData.filecode.startsWith('voequeue:')) {
              const saveRes = await fetch('/api/video-status', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'save_embed_url',
                  videoId: vidId,
                  targetHostType: targetHost,
                  embedUrl: pollData.embedUrl,
                }),
              })
              const saveData = await saveRes.json().catch(() => ({}))
              if (saveRes.ok && saveData.updatedVideoUrl) {
                latestVideoUrl = saveData.updatedVideoUrl
                setVideos((prev) =>
                  prev.map((v) => (v.id === vidId ? { ...v, video_url: latestVideoUrl } : v))
                )
                syncedViaRemote.push(targetHost)
                resolvedViaPoll = true
                break
              }
            }
          }

          if (resolvedViaPoll) continue
        }
      } catch {
        // fall through to Runner fallback
      }

      remainingRunnerTargets.push(targetHost)
    }

    if (remainingRunnerTargets.length === 0) {
      const liveServers = await refreshVideoStatus(vidId, latestVideoUrl)
      const verifiedState = buildVerifiedJobState(
        task.targetHosts,
        liveServers,
        syncedViaRemote
      )
      setJobStates((prev) => ({
        ...prev,
        [vidId]: verifiedState,
      }))
      markTaskFinished(vidId)
      return
    }

    if (syncedViaRemote.length > 0) {
      await refreshVideoStatus(vidId, latestVideoUrl)
    }

    if (stopRequestedRef.current) {
      setJobStates((prev) => ({
        ...prev,
        [vidId]: {
          status: 'error',
          stepName: 'Stopped before Runner dispatch',
        },
      }))
      markTaskFinished(vidId)
      return
    }

    if (dispatchMode !== 'bulk') {
      while (
        !stopRequestedRef.current &&
        Object.keys(pendingRunnerJobsRef.current).length >= dispatchMode
      ) {
        await new Promise((r) => setTimeout(r, 2000))
      }
      if (stopRequestedRef.current) {
        markTaskFinished(vidId)
        return
      }
    }

    setJobStates((prev) => ({
      ...prev,
      [vidId]: {
        status: 'dispatching',
        stepName: `Step 2: Dispatching ${remainingRunnerTargets.join(', ').toUpperCase()}...`,
      },
    }))

    try {
      const dispatchRes = await fetch('/api/relay-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: vidId,
          sourceUrls: task.sourceUrls,
          targetHostType: remainingRunnerTargets.join(','),
          title: task.video.title,
        }),
      })
      const dispatchData = await dispatchRes.json()

      if (!dispatchRes.ok || !dispatchData?.jobTag) {
        setJobStates((prev) => ({
          ...prev,
          [vidId]: {
            status: 'error',
            stepName: dispatchData?.error || 'Dispatch failed',
          },
        }))
        markTaskFinished(vidId)
        return
      }

      const jobTag = String(dispatchData.jobTag)
      pendingRunnerJobsRef.current[jobTag] = {
        jobTag,
        videoId: vidId,
        syncedViaRemote,
        runnerTargets: remainingRunnerTargets,
        latestVideoUrl,
      }
      setPendingRunnerCount(Object.keys(pendingRunnerJobsRef.current).length)

      setJobStates((prev) => ({
        ...prev,
        [vidId]: { status: 'queued', stepName: 'Queued on GitHub Runner...' },
      }))
    } catch (err) {
      setJobStates((prev) => ({
        ...prev,
        [vidId]: {
          status: 'error',
          stepName: err instanceof Error ? err.message : 'Unexpected error',
        },
      }))
      markTaskFinished(vidId)
    }
  }

  const handleStartReconcile = async () => {
    if (isReconciling || filteredQueue.length === 0) return

    stopRequestedRef.current = false
    pendingRunnerJobsRef.current = {}
    completedIdsRef.current = new Set()
    pollingBusyRef.current = false
    setPendingRunnerCount(0)
    setIsDispatching(true)
    isDispatchingRef.current = true
    setIsReconciling(true)

    const tasks = filteredQueue.map((q) => ({
      video: q.video,
      sourceUrls: q.activeUrls.join(','),
      targetHosts: q.missingTargets,
    }))

    totalTasksRef.current = tasks.length
    setReconcileSummary({ done: 0, total: tasks.length })

    let cursor = 0
    const workerCount =
      dispatchMode === 'bulk' ? Math.min(6, tasks.length) : Math.min(dispatchMode, tasks.length)

    const worker = async (workerIdx: number) => {
      await new Promise((r) => setTimeout(r, workerIdx * 180))
      while (!stopRequestedRef.current) {
        const idx = cursor++
        if (idx >= tasks.length) break
        await dispatchSingleReconcileTask(tasks[idx])
        await new Promise((r) => setTimeout(r, 150))
      }
    }

    await Promise.all(Array.from({ length: workerCount }, (_, idx) => worker(idx)))

    setIsDispatching(false)
    isDispatchingRef.current = false

    if (Object.keys(pendingRunnerJobsRef.current).length === 0) {
      setIsReconciling(false)
    }
  }

  const handleStopReconcile = () => {
    stopRequestedRef.current = true
    if (!isDispatchingRef.current) {
      pendingRunnerJobsRef.current = {}
      setPendingRunnerCount(0)
      setIsReconciling(false)
    }
  }

  const totalPendingUploads = filteredQueue.reduce(
    (sum, item) => sum + item.missingTargets.length,
    0
  )

  return (
    <div className="min-h-screen flex flex-col pb-32">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <div className="hero">
        <div className="eyebrow">// HOST SYNC &amp; BACKUP</div>
        <h1>Reconcile Hosts</h1>
        <p>
          Bulk Remote Upload + Parallel GitHub Runner Relay across {videos.length} published videos.
        </p>
        <div className="grid-floor" />
      </div>

      <main className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 flex-1">
        {/* Re-scan Button Row */}
        <div className="flex items-center justify-end mb-4">
          <button
            type="button"
            disabled={loading || scanning || isReconciling}
            onClick={() => runFullScan(videos, true, activeHosts)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 hover:border-[var(--cyan)]"
            style={{
              background: 'var(--card)',
              border: '1px solid var(--line)',
              color: 'var(--ink)',
            }}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`}
              style={{ color: scanning ? 'var(--cyan)' : 'var(--ink)' }}
            />
            {scanning ? `${scanProgress.done}/${scanProgress.total}` : 'Re-scan'}
          </button>
        </div>

        {/* Scan Progress Bar */}
        {scanning && scanProgress.total > 0 && (
          <div
            className="mb-4 p-3 rounded-xl space-y-1.5"
            style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: 'var(--ink)' }}>
              <span>Scanning published videos across hosts...</span>
              <span style={{ color: 'var(--cyan)' }}>
                {scanProgress.done} / {scanProgress.total}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg)' }}>
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: `${Math.round((scanProgress.done / scanProgress.total) * 100)}%`,
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                }}
              />
            </div>
          </div>
        )}

        {/* Dynamic Host Blocks + Prepared Add Host Slot */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 mb-4">
          {hostStats.map((stat) => {
            const vis = getHostVisual(stat.hostType)
            const isSelectedTarget = selectedTargetHosts.includes(stat.hostType)

            return (
              <div
                key={stat.hostType}
                onClick={() => toggleTargetHost(stat.hostType)}
                className="p-3 rounded-xl transition cursor-pointer select-none"
                style={
                  isSelectedTarget
                    ? {
                        background: 'var(--card)',
                        border: `1px solid ${vis.accentColor}`,
                        boxShadow: '0 0 14px rgba(61, 243, 255, 0.08)',
                      }
                    : {
                        background: 'var(--bg2)',
                        border: '1px solid var(--line)',
                        opacity: 0.55,
                      }
                }
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-extrabold shrink-0 ${vis.badgeCls}`}
                    >
                      {vis.short}
                    </span>
                    <span
                      className="font-orbitron text-[11px] font-extrabold uppercase truncate"
                      style={{ color: 'var(--ink)' }}
                    >
                      {stat.hostType}
                    </span>
                  </div>

                  <span
                    className="w-4 h-4 rounded flex items-center justify-center border shrink-0"
                    style={
                      isSelectedTarget
                        ? {
                            background: 'var(--pink)',
                            borderColor: 'var(--pink)',
                            color: '#0d0221',
                          }
                        : {
                            borderColor: 'var(--line)',
                            color: 'transparent',
                          }
                    }
                  >
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                </div>

                <div className="flex items-baseline gap-1.5">
                  <span className="font-orbitron text-xl font-extrabold tabular-nums" style={{ color: 'var(--ink)' }}>
                    {stat.liveCount}
                  </span>
                  <span className="text-[11px]" style={{ color: 'var(--sub)' }}>
                    live videos
                  </span>
                </div>

                <p
                  className="text-[10.5px] font-medium mt-1"
                  style={{
                    color: stat.missingRecoverableCount > 0 ? '#fcd34d' : 'var(--cyan)',
                  }}
                >
                  {stat.missingRecoverableCount > 0
                    ? `${stat.missingRecoverableCount} missing / dead`
                    : 'All recoverable synced'}
                </p>
              </div>
            )
          })}

          {/* Prepared Slot: Add New Host directly from API Credentials */}
          <Link
            href="/api-manager"
            className="p-3 rounded-xl transition flex flex-col items-center justify-center text-center gap-1 min-h-[104px] no-underline hover:border-[var(--cyan)]"
            style={{
              border: '1px dashed var(--line)',
              background: 'rgba(28, 15, 74, 0.45)',
            }}
          >
            <div
              className="w-7 h-7 rounded-full flex items-center justify-center"
              style={{
                background: 'var(--card)',
                border: '1px solid var(--line)',
                color: 'var(--cyan)',
              }}
            >
              <Plus className="w-4 h-4" />
            </div>
            <span className="text-xs font-bold" style={{ color: 'var(--ink)' }}>
              Add Host Slot
            </span>
            <span className="text-[10px]" style={{ color: 'var(--sub)' }}>
              Auto-appears here
            </span>
          </Link>
        </div>

        {/* Summary Strip */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl mb-4 text-[11px]"
          style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium" style={{ color: 'var(--sub)' }}>
            <span>
              Published: <strong style={{ color: 'var(--ink)' }}>{videos.length}</strong>
            </span>
            <span>·</span>
            <span>
              To Reconcile:{' '}
              <strong style={{ color: 'var(--cyan)' }}>
                {filteredQueue.length} video{filteredQueue.length === 1 ? '' : 's'}
              </strong>{' '}
              ({totalPendingUploads} host uploads)
            </span>
            {unverifiedCount > 0 && (
              <>
                <span>·</span>
                <span className="text-amber-300">
                  {unverifiedCount} unverified (Re-scan)
                </span>
              </>
            )}
            {unrecoverableCount > 0 && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1" style={{ color: 'var(--pink)' }}>
                  <AlertTriangle className="w-3 h-3" />
                  {unrecoverableCount} dead on all hosts
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <span style={{ color: 'var(--sub)' }}>Mode:</span>
            <button
              type="button"
              disabled={isReconciling}
              onClick={() => setDispatchMode('bulk')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold cursor-pointer"
              style={
                dispatchMode === 'bulk'
                  ? {
                      background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                      color: '#0d0221',
                    }
                  : {
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                      color: 'var(--sub)',
                    }
              }
            >
              <Zap className="w-3 h-3" />
              Bulk (All)
            </button>
            <button
              type="button"
              disabled={isReconciling}
              onClick={() => setDispatchMode(5)}
              className="px-2 py-0.5 rounded font-bold cursor-pointer"
              style={
                dispatchMode === 5
                  ? {
                      background: 'rgba(61, 243, 255, 0.2)',
                      border: '1px solid var(--cyan)',
                      color: 'var(--cyan)',
                    }
                  : {
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                      color: 'var(--sub)',
                    }
              }
            >
              5x
            </button>
            <button
              type="button"
              disabled={isReconciling}
              onClick={() => setDispatchMode(2)}
              className="px-2 py-0.5 rounded font-bold cursor-pointer"
              style={
                dispatchMode === 2
                  ? {
                      background: 'rgba(61, 243, 255, 0.2)',
                      border: '1px solid var(--cyan)',
                      color: 'var(--cyan)',
                    }
                  : {
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                      color: 'var(--sub)',
                    }
              }
            >
              2x
            </button>
          </div>
        </div>

        {/* Reconciliation Queue List */}
        {loading ? (
          <div className="space-y-2">
            {[...Array(5)].map((_, i) => (
              <div
                key={i}
                className="h-16 rounded-xl animate-pulse"
                style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
              />
            ))}
          </div>
        ) : filteredQueue.length === 0 ? (
          <div
            className="p-10 rounded-2xl text-center space-y-1.5"
            style={{ border: '1px dashed var(--line)', background: 'rgba(28, 15, 74, 0.35)' }}
          >
            <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-400" />
            <p className="text-sm font-bold" style={{ color: 'var(--ink)' }}>
              {scanning
                ? 'Scanning your published videos...'
                : 'All selected hosts are balanced!'}
            </p>
            <p className="text-xs" style={{ color: 'var(--sub)' }}>
              {scanning
                ? 'Checking which published videos are missing a host backup.'
                : 'Every recoverable published video is already live on all selected hosts.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredQueue.map((item) => {
              const job = jobStates[item.video.id]
              return (
                <div
                  key={item.video.id}
                  className="rounded-xl p-2.5 flex items-center justify-between gap-2.5 transition hover:border-[var(--cyan)]"
                  style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className="w-16 aspect-video rounded-lg overflow-hidden shrink-0 flex items-center justify-center"
                      style={{ background: 'var(--bg2)', border: '1px solid var(--line)' }}
                    >
                      {item.video.thumbnail_url ? (
                        <img
                          src={item.video.thumbnail_url}
                          alt={item.video.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-4 h-4" style={{ color: 'var(--sub)' }} />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold truncate" style={{ color: 'var(--ink)' }}>
                        {item.video.title}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[10px]">
                        <span className="text-emerald-400 font-semibold">
                          From: {item.activeLabels.join(', ')}
                        </span>
                        <span style={{ color: 'var(--sub)' }}>→</span>
                        <span className="text-amber-300 font-semibold">
                          Needs: {item.missingTargets.map((t) => t.toUpperCase()).join(', ')}
                        </span>
                      </div>

                      {job && (
                        <div className="flex items-center gap-2 mt-1">
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-semibold"
                            style={{
                              color:
                                job.status === 'done'
                                  ? '#6ee7b7'
                                  : job.status === 'error'
                                  ? 'var(--pink)'
                                  : 'var(--cyan)',
                            }}
                          >
                            {job.status === 'done' ? (
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                            ) : job.status === 'error' ? (
                              <XCircle className="w-3 h-3 shrink-0" />
                            ) : (
                              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                            )}
                            <span className="truncate max-w-[200px] sm:max-w-xs">{job.stepName}</span>
                          </span>

                          {job.htmlUrl && (
                            <a
                              href={job.htmlUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10px] hover:underline inline-flex items-center gap-0.5 shrink-0"
                              style={{ color: 'var(--cyan)' }}
                            >
                              Log <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </main>

      {/* Bottom Sticky Reconcile Action Bar */}
      <div className="fixed bottom-4 inset-x-0 z-40 px-3 flex justify-center">
        <div
          className="rounded-2xl shadow-2xl px-4 py-3 max-w-md w-full space-y-2 backdrop-blur-md"
          style={{
            background: 'rgba(23, 10, 62, 0.94)',
            border: '1px solid var(--line)',
            boxShadow: '0 0 28px rgba(61, 243, 255, 0.2)',
            color: 'var(--ink)',
          }}
        >
          {reconcileSummary && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: 'var(--sub)' }}>
                <span>
                  {isDispatching
                    ? 'Dispatching Step 1 & Step 2...'
                    : isReconciling
                    ? `Tracking ${pendingRunnerCount} active runner job(s)...`
                    : 'Reconcile Run Complete'}
                </span>
                <span style={{ color: 'var(--cyan)' }}>
                  {reconcileSummary.done} / {reconcileSummary.total}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg)' }}>
                <div
                  className="h-full transition-all duration-500"
                  style={{
                    width: `${
                      reconcileSummary.total > 0
                        ? Math.round((reconcileSummary.done / reconcileSummary.total) * 100)
                        : 0
                    }%`,
                    background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  }}
                />
              </div>
            </div>
          )}

          {isReconciling ? (
            <button
              type="button"
              onClick={handleStopReconcile}
              className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-orbitron text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              {isDispatching ? 'Stop Dispatching Remaining' : 'Stop Live Tracking'}
            </button>
          ) : (
            <button
              type="button"
              disabled={scanning || filteredQueue.length === 0 || selectedTargetHosts.length === 0}
              onClick={handleStartReconcile}
              className="w-full py-2.5 rounded-xl hover:brightness-110 disabled:opacity-40 font-orbitron text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition"
              style={{
                background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                color: '#0d0221',
              }}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Reconcile Now ({filteredQueue.length} video{filteredQueue.length === 1 ? '' : 's'})
            </button>
          )}
        </div>
      </div>
    </div>
  )
}