'use client'

import { useState, useEffect, useRef } from 'react'
import {
  X,
  Trash2,
  UserPlus,
  Tag,
  Bookmark,
  ExternalLink,
  Loader2,
  AlertTriangle,
  Plus,
  Link2,
  Edit3,
  RefreshCw,
  CheckCircle2,
  XCircle,
  UploadCloud,
  Save,
} from 'lucide-react'

export interface VideoItem {
  id: number
  title: string
  description?: string | null
  video_url: string
  thumbnail_url?: string | null
  duration?: string | null
  model?: string | null
  tags?: string | null
  section?: string | null
  views?: number | null
  is_bookmarked?: boolean
  created_at: string
}

interface ModelItem {
  id: number
  name: string
}

interface HostApiRow {
  id: number
  label: string
  host_type: string
  is_active: boolean
}

interface AvailableHost {
  hostType: string
  label: string
}

interface MyVidsterAccount {
  id: number
  label: string
  client_id?: string
}

interface MyVidsterChannel {
  id: number
  channel_id: string
  name: string
  account_id?: string
}

interface ServerStatus {
  url: string
  hostType: string
  filecode: string
  active: boolean | null
  statusText: string
}

interface RelayJobState {
  jobTag: string
  targetHost: string
  status: 'queued' | 'in_progress' | 'completed'
  conclusion: string | null
  stepName: string
  htmlUrl?: string
}

type ActionTab = 'menu' | 'edit' | 'delete' | 'model' | 'tags' | 'bookmark'

interface MultiActionModalProps {
  isOpen: boolean
  onClose: () => void
  selectedVideos: VideoItem[]
  initialTab?: ActionTab
  onSuccess: () => void
}

function parseTagsList(raw?: string | null): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((t) => t.trim().replace(/^#/, ''))
    .filter(Boolean)
}

function toggleCategoryTagInCsv(currentCsv: string, targetCategory: 'gay' | 'straight'): string {
  const parts = parseTagsList(currentCsv).filter((t) => {
    const l = t.toLowerCase()
    return l !== 'gay' && l !== 'straight' && l !== 'str8'
  })
  return [targetCategory, ...parts].join(', ')
}

function appendTagToCsv(currentCsv: string, tagToAdd: string): string {
  const list = parseTagsList(currentCsv)
  const exists = list.some((t) => t.toLowerCase() === tagToAdd.toLowerCase())
  if (exists) return list.join(', ')
  return [...list, tagToAdd].join(', ')
}

function buildTweetText(videos: VideoItem[], baseDomain: string): string {
  const cleanDomain = baseDomain.trim().replace(/\/+$/, '')
  return videos
    .slice(0, 3)
    .map((v) => `${v.title}\n${cleanDomain ? `${cleanDomain}/player/${v.id}` : `/player/${v.id}`}`)
    .join('\n\n')
}

export default function MultiActionModal({
  isOpen,
  onClose,
  selectedVideos,
  initialTab = 'menu',
  onSuccess,
}: MultiActionModalProps) {
  const [modalVideos, setModalVideos] = useState<VideoItem[]>([])
  const wasOpenRef = useRef(false)
  const onSuccessRef = useRef(onSuccess)
  onSuccessRef.current = onSuccess

  const [tab, setTab] = useState<ActionTab>(initialTab)
  const [busy, setBusy] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null)

  const [models, setModels] = useState<ModelItem[]>([])
  const [availableHosts, setAvailableHosts] = useState<AvailableHost[]>([])
  const [modelInput, setModelInput] = useState('')
  const [tagsInput, setTagsInput] = useState('')
  const [tagSaveMode, setTagSaveMode] = useState<'replace' | 'append'>('replace')

  // Edit Video Details State
  const [editTitle, setEditTitle] = useState('')
  const [editVideoUrl, setEditVideoUrl] = useState('')
  const [editThumbUrl, setEditThumbUrl] = useState('')
  const [editModel, setEditModel] = useState('')
  const [editTags, setEditTags] = useState('')
  const [checkingStatus, setCheckingStatus] = useState(false)
  const [serverStatuses, setServerStatuses] = useState<ServerStatus[]>([])

  // Two-Step Recovery & GitHub Runner Relay State
  const [selectedTargetHost, setSelectedTargetHost] = useState('')
  const [startingRelay, setStartingRelay] = useState(false)
  const [manualRawUrl, setManualRawUrl] = useState('')
  const [recoveryMsg, setRecoveryMsg] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null)
  const [relayJob, setRelayJob] = useState<RelayJobState | null>(null)

  // Bookmark State
  const [bookmarkPlatform, setBookmarkPlatform] = useState<'myvidster' | 'x'>('myvidster')
  const [mvAccounts, setMvAccounts] = useState<MyVidsterAccount[]>([])
  const [mvChannels, setMvChannels] = useState<MyVidsterChannel[]>([])
  const [selectedAccountId, setSelectedAccountId] = useState<string>('')
  const [selectedChannelId, setSelectedChannelId] = useState<string>('')
  const [privacy, setPrivacy] = useState<'2' | '0' | '1'>('2')
  const [siteUrl, setSiteUrl] = useState('')
  const [savingSiteUrl, setSavingSiteUrl] = useState(false)
  const [mvProgress, setMvProgress] = useState<string>('')
  const [xTweetText, setXTweetText] = useState('')

  // Paste Channel URL Modal
  const [channelModalOpen, setChannelModalOpen] = useState(false)
  const [channelUrlInput, setChannelUrlInput] = useState('')
  const [savingChannel, setSavingChannel] = useState(false)

  const singleVideo = modalVideos.length === 1 ? modalVideos[0] : null

  const existingTagsAcrossSelected = Array.from(
    new Map(
      modalVideos
        .flatMap((v) => parseTagsList(v.tags))
        .map((t) => [t.toLowerCase(), t])
    ).values()
  )

  const checkVideoServerStatuses = async (urlsCsv: string) => {
    if (!urlsCsv.trim()) {
      setServerStatuses([])
      return
    }
    setCheckingStatus(true)
    try {
      const res = await fetch(`/api/video-status?urls=${encodeURIComponent(urlsCsv)}`)
      const data = await res.json()
      if (res.ok && Array.isArray(data.servers)) {
        setServerStatuses(data.servers)
      }
    } catch {
      // silent
    }
    setCheckingStatus(false)
  }

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false
      return
    }

    if (wasOpenRef.current) return
    wasOpenRef.current = true

    const snapshot = [...selectedVideos]
    setModalVideos(snapshot)
    setTab(initialTab)
    setStatusMsg(null)
    setRecoveryMsg(null)
    setMvProgress('')
    setManualRawUrl('')
    setRelayJob(null)
    setSelectedTargetHost('')

    localStorage.removeItem('gaynly_client_domain')

    if (snapshot.length === 1) {
      const v = snapshot[0]
      setEditTitle(v.title || '')
      setEditVideoUrl(v.video_url || '')
      setEditThumbUrl(v.thumbnail_url || '')
      setEditModel(v.model || '')
      setEditTags(v.tags || '')
      setModelInput(v.model || '')
      setTagsInput(v.tags || '')
      setTagSaveMode('replace')
      setServerStatuses([])
      if (initialTab === 'edit') {
        checkVideoServerStatuses(v.video_url || '')
      }
    } else if (snapshot.length > 1) {
      const uniqueModels = Array.from(
        new Set(snapshot.map((v) => (v.model || '').trim()).filter(Boolean))
      )
      setModelInput(uniqueModels.length === 1 ? uniqueModels[0] : '')

      const perVideoSets = snapshot.map(
        (v) => new Set(parseTagsList(v.tags).map((t) => t.toLowerCase()))
      )
      const firstTags = parseTagsList(snapshot[0]?.tags)
      const commonTags = firstTags.filter((t) =>
        perVideoSets.every((s) => s.has(t.toLowerCase()))
      )
      const uniqueTags = Array.from(
        new Map(
          snapshot
            .flatMap((v) => parseTagsList(v.tags))
            .map((t) => [t.toLowerCase(), t])
        ).values()
      )

      setTagsInput((commonTags.length > 0 ? commonTags : uniqueTags).join(', '))
      setTagSaveMode('append')
    }

    fetch('/api/site-config')
      .then((r) => r.json())
      .then((d) => {
        const fetchedUrl = String(d?.siteUrl || '').trim()
        setSiteUrl(fetchedUrl)
        setXTweetText(buildTweetText(snapshot, fetchedUrl))
      })
      .catch(() => {
        setXTweetText(buildTweetText(snapshot, ''))
      })

    fetch('/api/models')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d)) setModels(d)
      })
      .catch(() => {})

    fetch('/api/host-apis')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d)) {
          const map = new Map<string, AvailableHost>()
          for (const row of d as HostApiRow[]) {
            const type = (row.host_type || '').toLowerCase().trim()
            if (row.is_active && type && type !== 'myvidster' && !map.has(type)) {
              map.set(type, { hostType: type, label: row.label })
            }
          }
          setAvailableHosts(Array.from(map.values()))
        }
      })
      .catch(() => {})

    fetch('/api/myvidster')
      .then((r) => r.json())
      .then((d) => {
        const accs = d.accounts || []
        const chs = d.channels || []
        setMvAccounts(accs)
        setMvChannels(chs)
        if (accs.length > 0) setSelectedAccountId(String(accs[0].id))
        if (chs.length > 0) setSelectedChannelId(String(chs[0].channel_id))
      })
      .catch(() => {})
  }, [isOpen, initialTab, selectedVideos])

  const activeServers = serverStatuses.filter((s) => s.active === true)
  const deadServers = serverStatuses.filter((s) => s.active === false)
  const activeTypeSet = new Set(activeServers.map((s) => s.hostType.toLowerCase()))
  const deadTypeSet = new Set(deadServers.map((s) => s.hostType.toLowerCase()))

  const targetHostOptions: { hostType: string; badge: 'dead' | 'backup' }[] = []
  const seenTargets = new Set<string>()

  for (const ds of deadServers) {
    const t = ds.hostType.toLowerCase()
    if (t && t !== 'unknown' && !seenTargets.has(t)) {
      seenTargets.add(t)
      targetHostOptions.push({ hostType: t, badge: 'dead' })
    }
  }
  for (const ah of availableHosts) {
    const t = ah.hostType.toLowerCase()
    if (!activeTypeSet.has(t) && !seenTargets.has(t)) {
      seenTargets.add(t)
      targetHostOptions.push({
        hostType: t,
        badge: deadTypeSet.has(t) ? 'dead' : 'backup',
      })
    }
  }

  useEffect(() => {
    if (targetHostOptions.length === 0) {
      setSelectedTargetHost('')
      return
    }
    if (!targetHostOptions.some((o) => o.hostType === selectedTargetHost)) {
      setSelectedTargetHost(targetHostOptions[0].hostType)
    }
  }, [serverStatuses, availableHosts, selectedTargetHost])

  // Poll GitHub Actions Relay status every 5 seconds while job is running
  useEffect(() => {
    if (!isOpen || !relayJob || relayJob.status === 'completed') return

    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          jobTag: relayJob.jobTag,
          videoId: String(singleVideo?.id || 'manual'),
        })
        const res = await fetch(`/api/relay-upload?${params.toString()}`)
        if (res.ok) {
          const data = await res.json()
          setRelayJob((prev) =>
            prev
              ? {
                  ...prev,
                  status: data.status || prev.status,
                  conclusion: data.conclusion ?? prev.conclusion,
                  stepName: data.stepName || prev.stepName,
                  htmlUrl: data.htmlUrl || prev.htmlUrl,
                }
              : null
          )

          if (data.status === 'completed') {
            if (data.conclusion === 'success') {
              const nextUrls = data.updatedVideoUrl || editVideoUrl
              if (data.updatedVideoUrl) {
                setEditVideoUrl(data.updatedVideoUrl)
              }
              setRecoveryMsg({
                type: 'ok',
                text: `GitHub Runner finished uploading to ${relayJob.targetHost.toUpperCase()} and updated Supabase!`,
              })
              checkVideoServerStatuses(nextUrls)
              onSuccessRef.current()
            } else {
              setRecoveryMsg({
                type: 'err',
                text: `GitHub Runner finished with status: ${data.conclusion || 'failed'}. Open the Run Log to see details or try a fresh 1DM link.`,
              })
            }
          }
        }
      } catch {
        // keep polling cleanly
      }
    }, 5000)

    return () => clearTimeout(timer)
  }, [isOpen, relayJob, singleVideo, editVideoUrl])

  if (!isOpen) return null

  const selectedIds = modalVideos.map((v) => v.id)

  const handleOpenEditTab = () => {
    setTab('edit')
    setStatusMsg(null)
    setRecoveryMsg(null)
    setManualRawUrl('')
    setRelayJob(null)
    if (singleVideo) {
      checkVideoServerStatuses(editVideoUrl || singleVideo.video_url || '')
    }
  }

  const handleSaveEditDetails = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!singleVideo || !editTitle.trim()) return
    setBusy(true)
    setStatusMsg(null)

    const tagParts = parseTagsList(editTags).map((t) => t.toLowerCase())
    const inferredSection =
      tagParts.includes('straight') || tagParts.includes('str8') ? 'straight' : 'gay'

    try {
      const res = await fetch('/api/videos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: singleVideo.id,
          title: editTitle.trim(),
          video_url: editVideoUrl.trim(),
          thumbnail_url: editThumbUrl.trim(),
          model: editModel.trim(),
          tags: editTags.trim(),
          section: inferredSection,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update video details')

      setStatusMsg({ type: 'ok', text: 'Video details updated!' })
      onSuccessRef.current()
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Update failed',
      })
    }
    setBusy(false)
  }

  const handleStartGitHubRelay = async (targetHostType: string, useManualUrl: boolean) => {
    if (!singleVideo || !targetHostType) return
    if (useManualUrl && !manualRawUrl.trim()) return

    const activeUrlsCsv = activeServers.map((s) => s.url).join(',')
    if (!useManualUrl && !activeUrlsCsv) {
      setRecoveryMsg({
        type: 'err',
        text: 'No active embed server found to extract from.',
      })
      return
    }

    const videoTitle = editTitle.trim() || singleVideo.title
    const cleanManual = useManualUrl ? manualRawUrl.trim() : ''

    setStartingRelay(true)
    setRelayJob(null)
    setRecoveryMsg({
      type: 'info',
      text: `Step 1: Trying fast remote upload to ${targetHostType.toUpperCase()}...`,
    })

    // STEP 1: Try Remote Upload (/upload/url) first
    try {
      const step1Res = await fetch('/api/video-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: singleVideo.id,
          sourceUrls: activeUrlsCsv,
          activeUrl: activeServers[0]?.url || '',
          sourceHostType: activeServers[0]?.hostType || '',
          targetHostType,
          manualRawUrl: cleanManual,
          title: videoTitle,
        }),
      })
      const step1Data = await step1Res.json().catch(() => ({}))

      if (step1Res.ok && step1Data?.newEmbedUrl) {
        const nextUrls = step1Data.updatedVideoUrl || editVideoUrl
        if (step1Data.updatedVideoUrl) setEditVideoUrl(step1Data.updatedVideoUrl)
        if (useManualUrl) setManualRawUrl('')
        setRecoveryMsg({
          type: 'ok',
          text: `Step 1 Remote Upload succeeded for ${targetHostType.toUpperCase()} and updated Supabase!`,
        })
        checkVideoServerStatuses(nextUrls)
        onSuccessRef.current()
        setStartingRelay(false)
        return
      }

      if (step1Res.ok && step1Data?.pendingTransfer && step1Data?.transferCode) {
        const transferCode = String(step1Data.transferCode)
        setRecoveryMsg({
          type: 'info',
          text: `Step 1 queued on ${targetHostType.toUpperCase()} (${transferCode}). Waiting for final file link...`,
        })

        let transferResolved = false
        for (let attempt = 0; attempt < 25; attempt++) {
          await new Promise((r) => setTimeout(r, 3000))
          const pollParams = new URLSearchParams({
            checkUpload: '1',
            hostType: targetHostType,
            filecode: transferCode,
            title: videoTitle,
          })
          const pollRes = await fetch(`/api/video-status?${pollParams.toString()}`).catch(() => null)
          if (!pollRes || !pollRes.ok) continue

          const pollData = await pollRes.json().catch(() => ({}))
          if (pollData.failed) {
            break
          }

          setRecoveryMsg({
            type: 'info',
            text: `Step 1 transferring on ${targetHostType.toUpperCase()} (${pollData.status || 'processing'}, ${pollData.progress || 0}%)...`,
          })

          if (pollData.embedUrl && pollData.filecode && !/^ru[a-z0-9_-]+$/i.test(pollData.filecode)) {
            const saveRes = await fetch('/api/video-status', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'save_embed_url',
                videoId: singleVideo.id,
                targetHostType,
                embedUrl: pollData.embedUrl,
              }),
            })
            const saveData = await saveRes.json().catch(() => ({}))
            if (saveRes.ok && saveData.updatedVideoUrl) {
              setEditVideoUrl(saveData.updatedVideoUrl)
              if (useManualUrl) setManualRawUrl('')
              setRecoveryMsg({
                type: 'ok',
                text: `Step 1 Remote Upload finished on ${targetHostType.toUpperCase()} and updated Supabase!`,
              })
              checkVideoServerStatuses(saveData.updatedVideoUrl)
              onSuccessRef.current()
              transferResolved = true
              break
            }
          }
        }

        if (transferResolved) {
          setStartingRelay(false)
          return
        }
      }

      setRecoveryMsg({
        type: 'info',
        text: `Step 1 remote upload unavailable (${step1Data?.error || 'unsupported'}). Falling back to Step 2: GitHub Runner...`,
      })
    } catch {
      setRecoveryMsg({
        type: 'info',
        text: `Step 1 skipped. Falling back to Step 2: GitHub Runner...`,
      })
    }

    // STEP 2: Fallback to GitHub Actions Runner Relay
    try {
      const res = await fetch('/api/relay-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: singleVideo.id,
          sourceUrls: activeUrlsCsv,
          manualRawUrl: cleanManual,
          targetHostType,
          title: videoTitle,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        setRecoveryMsg({
          type: 'err',
          text: data.error || 'Failed to trigger GitHub Runner.',
        })
        setStartingRelay(false)
        return
      }

      if (useManualUrl) setManualRawUrl('')

      setRelayJob({
        jobTag: data.jobTag,
        targetHost: targetHostType,
        status: 'queued',
        conclusion: null,
        stepName: 'Dispatched to GitHub Runner...',
      })

      setRecoveryMsg({
        type: 'info',
        text: `Step 2: GitHub Runner started for ${targetHostType.toUpperCase()}! Tracking live progress below...`,
      })
    } catch (err) {
      setRecoveryMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to start GitHub Runner.',
      })
    }
    setStartingRelay(false)
  }

  const handleBulkDelete = async () => {
    setBusy(true)
    setStatusMsg(null)
    try {
      const res = await fetch('/api/videos', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Delete failed')
      onSuccessRef.current()
      onClose()
    } catch (e) {
      setStatusMsg({ type: 'err', text: e instanceof Error ? e.message : 'Delete failed' })
    }
    setBusy(false)
  }

  const handleAssignModel = async () => {
    if (!modelInput.trim()) return
    setBusy(true)
    setStatusMsg(null)
    try {
      const res = await fetch('/api/videos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: selectedIds,
          action: 'set_model',
          model: modelInput.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to tag model')
      onSuccessRef.current()
      onClose()
    } catch (e) {
      setStatusMsg({ type: 'err', text: e instanceof Error ? e.message : 'Failed to tag model' })
    }
    setBusy(false)
  }

  const handleSaveTags = async () => {
    if (tagSaveMode === 'append' && !tagsInput.trim()) return
    setBusy(true)
    setStatusMsg(null)
    try {
      const res = await fetch('/api/videos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: selectedIds,
          action: tagSaveMode === 'replace' ? 'set_tags' : 'add_tags',
          tags: tagsInput.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to save tags')
      onSuccessRef.current()
      onClose()
    } catch (e) {
      setStatusMsg({ type: 'err', text: e instanceof Error ? e.message : 'Failed to save tags' })
    }
    setBusy(false)
  }

  const handleAddChannelByUrl = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!channelUrlInput.trim()) return
    setSavingChannel(true)

    const selAcc = mvAccounts.find((a) => String(a.id) === selectedAccountId)

    try {
      const res = await fetch('/api/myvidster', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_channel_url',
          channelInput: channelUrlInput.trim(),
          userId: selAcc?.client_id || '',
          accountId: selectedAccountId,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to add channel')

      if (data.data) {
        setMvChannels((prev) => {
          const filtered = prev.filter((c) => c.channel_id !== data.data.channel_id)
          return [...filtered, data.data].sort((a, b) => a.name.localeCompare(b.name))
        })
        setSelectedChannelId(data.data.channel_id)
        setChannelUrlInput('')
        setChannelModalOpen(false)
        setStatusMsg({ type: 'ok', text: `Saved channel "${data.data.name}"!` })
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error adding channel')
    }
    setSavingChannel(false)
  }

  const handleDeleteChannel = async (chId: string) => {
    if (!confirm('Remove this channel from the list?')) return
    try {
      await fetch(`/api/myvidster?channel_id=${encodeURIComponent(chId)}`, { method: 'DELETE' })
      const nextChannels = mvChannels.filter((c) => c.channel_id !== chId)
      setMvChannels(nextChannels)
      if (selectedChannelId === chId) {
        setSelectedChannelId(nextChannels[0]?.channel_id || '')
      }
    } catch {
      // silent
    }
  }

  const persistSiteUrlToRoute = async (rawUrl: string): Promise<string> => {
    const res = await fetch('/api/site-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ siteUrl: rawUrl }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Failed to save Client Site Domain')
    const saved = String(data.siteUrl || rawUrl).trim()
    setSiteUrl(saved)
    setXTweetText(buildTweetText(modalVideos, saved))
    return saved
  }

  const handleSaveSiteUrl = async () => {
    if (!siteUrl.trim()) return
    setSavingSiteUrl(true)
    setStatusMsg(null)
    try {
      const saved = await persistSiteUrlToRoute(siteUrl)
      setStatusMsg({ type: 'ok', text: `Client Site Domain saved: ${saved}` })
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save domain',
      })
    }
    setSavingSiteUrl(false)
  }

  const handleMyVidsterQueue = async () => {
    if (!siteUrl.trim()) {
      setStatusMsg({ type: 'err', text: 'Please enter your Client Site Domain first.' })
      return
    }
    if (!selectedAccountId) {
      setStatusMsg({ type: 'err', text: 'Please add a MyVidster account in API Credentials first.' })
      return
    }
    if (!selectedChannelId) {
      setStatusMsg({ type: 'err', text: 'Please select or add a Channel first.' })
      return
    }

    setBusy(true)
    setStatusMsg(null)

    let activeSiteUrl = siteUrl.trim()
    try {
      activeSiteUrl = await persistSiteUrlToRoute(activeSiteUrl)
    } catch {
      // continue with provided siteUrl
    }

    let successCount = 0
    let lastError = ''

    for (let i = 0; i < modalVideos.length; i++) {
      const vid = modalVideos[i]
      setMvProgress(`[${i + 1}/${modalVideos.length}] Bookmarking: ${vid.title}`)

      try {
        const res = await fetch('/api/myvidster', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'bookmark_video',
            accountId: selectedAccountId,
            channelId: selectedChannelId,
            privacy,
            siteUrl: activeSiteUrl,
            video: vid,
          }),
        })
        const data = await res.json()
        if (res.ok) {
          successCount++
        } else {
          lastError = data.error || 'Server error'
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Network error'
      }

      if (i < modalVideos.length - 1) {
        const waitMs = (i + 1) % 14 === 0 ? 65000 : 4200
        setMvProgress(
          waitMs > 5000
            ? `Batch cooldown (65s) after 14 items... (${successCount} done)`
            : `Waiting 4.2s before next... (${successCount} done)`
        )
        await new Promise((r) => setTimeout(r, waitMs))
      }
    }

    setBusy(false)
    setMvProgress('')

    if (successCount === modalVideos.length) {
      setStatusMsg({ type: 'ok', text: `Success! ${successCount} video(s) bookmarked to MyVidster.` })
      onSuccessRef.current()
    } else {
      setStatusMsg({
        type: 'err',
        text: `${successCount} / ${modalVideos.length} succeeded. Error: ${lastError}`,
      })
    }
  }

  const handlePostToX = async () => {
    if (siteUrl.trim()) {
      await persistSiteUrlToRoute(siteUrl).catch(() => {})
    }
    const intentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(xTweetText)}`
    window.open(intentUrl, '_blank', 'noopener,noreferrer')

    await fetch('/api/videos', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selectedIds, action: 'mark_bookmarked' }),
    })
    onSuccessRef.current()
    onClose()
  }

  const recoverySource = activeServers[0] || null
  const canAutoBackup = Boolean(recoverySource && targetHostOptions.length > 0 && selectedTargetHost)
  const canManualRecover = Boolean(targetHostOptions.length > 0 && selectedTargetHost)
  const areAllServersDead =
    serverStatuses.length > 0 &&
    activeServers.length === 0 &&
    deadServers.length === serverStatuses.length
  const isRelayRunning = Boolean(relayJob && relayJob.status !== 'completed')

  const inputStyle = {
    background: 'var(--bg)',
    border: '1px solid var(--line)',
    color: 'var(--ink)',
  }

  const renderStatusStyle = (type: 'ok' | 'err' | 'info') => {
    if (type === 'ok') {
      return {
        background: 'rgba(16, 185, 129, 0.12)',
        borderColor: 'rgba(16, 185, 129, 0.45)',
        color: '#6ee7b7',
      }
    }
    if (type === 'info') {
      return {
        background: 'rgba(245, 158, 11, 0.12)',
        borderColor: 'rgba(245, 158, 11, 0.45)',
        color: '#fcd34d',
      }
    }
    return {
      background: 'rgba(255, 62, 200, 0.12)',
      borderColor: 'var(--pink)',
      color: 'var(--pink)',
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 select-none"
      style={{ background: 'rgba(6, 1, 18, 0.78)', backdropFilter: 'blur(4px)' }}
    >
      <div
        className="rounded-2xl max-w-md w-full p-5 shadow-2xl flex flex-col max-h-[88vh] overflow-y-auto modern-scroll"
        style={{
          background: 'var(--bg2)',
          border: '1px solid var(--line)',
          boxShadow: '0 0 36px rgba(61, 243, 255, 0.18)',
        }}
      >
        <div
          className="flex items-center justify-between pb-3 mb-4"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div>
            <h3
              className="font-orbitron text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--cyan)' }}
            >
              // Bulk Actions ({modalVideos.length} selected)
            </h3>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--sub)' }}>
              {tab === 'menu' && 'Choose an action to apply'}
              {tab === 'edit' && 'Edit title, tags, links & check host status'}
              {tab === 'delete' && 'Confirm permanent deletion'}
              {tab === 'model' && 'Assign performer / model'}
              {tab === 'tags' && (modalVideos.length === 1 ? 'Edit video tags' : 'Update tags on selected videos')}
              {tab === 'bookmark' && 'Syndicate to MyVidster or X.com'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy || startingRelay}
            className="sidebar-close"
            aria-label="Close Modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {statusMsg && tab !== 'edit' && (
          <div
            className="mb-3 p-2.5 rounded-xl border text-xs font-semibold"
            style={renderStatusStyle(statusMsg.type)}
          >
            {statusMsg.text}
          </div>
        )}

        {/* TAB 0: MENU */}
        {tab === 'menu' && (
          <div className="grid grid-cols-1 gap-2">
            {modalVideos.length === 1 && (
              <button
                type="button"
                onClick={handleOpenEditTab}
                className="flex items-center gap-3 p-3 rounded-xl transition text-left cursor-pointer hover:border-[var(--cyan)]"
                style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
              >
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                  style={{
                    background: 'rgba(61, 243, 255, 0.12)',
                    border: '1px solid rgba(61, 243, 255, 0.4)',
                    color: 'var(--cyan)',
                  }}
                >
                  <Edit3 className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold" style={{ color: 'var(--ink)' }}>
                    Edit Video Details
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--sub)' }}>
                    Title, tags, URLs, thumbnail &amp; host status
                  </p>
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => setTab('model')}
              className="flex items-center gap-3 p-3 rounded-xl transition text-left cursor-pointer hover:border-[var(--cyan)]"
              style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{
                  background: 'rgba(59, 130, 246, 0.16)',
                  border: '1px solid rgba(59, 130, 246, 0.4)',
                  color: '#93c5fd',
                }}
              >
                <UserPlus className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold" style={{ color: 'var(--ink)' }}>
                  Tag to a Model
                </p>
                <p className="text-[11px]" style={{ color: 'var(--sub)' }}>
                  Assign or create creator name
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('tags')}
              className="flex items-center gap-3 p-3 rounded-xl transition text-left cursor-pointer hover:border-[var(--cyan)]"
              style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{
                  background: 'rgba(245, 158, 11, 0.16)',
                  border: '1px solid rgba(245, 158, 11, 0.4)',
                  color: '#fcd34d',
                }}
              >
                <Tag className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold" style={{ color: 'var(--ink)' }}>
                  Edit / Add Tags
                </p>
                <p className="text-[11px]" style={{ color: 'var(--sub)' }}>
                  Set gay / straight or edit comma-separated tags
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('bookmark')}
              className="flex items-center gap-3 p-3 rounded-xl transition text-left cursor-pointer hover:border-[var(--pink)]"
              style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{
                  background: 'rgba(255, 62, 200, 0.14)',
                  border: '1px solid rgba(255, 62, 200, 0.45)',
                  color: 'var(--pink)',
                }}
              >
                <Bookmark className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold" style={{ color: 'var(--ink)' }}>
                  Bookmark to MyVidster / X.com
                </p>
                <p className="text-[11px]" style={{ color: 'var(--sub)' }}>
                  Auto-queue or post link
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('delete')}
              className="flex items-center gap-3 p-3 rounded-xl transition text-left cursor-pointer hover:brightness-110"
              style={{
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
              }}
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{
                  background: 'rgba(239, 68, 68, 0.2)',
                  color: '#fca5a5',
                }}
              >
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold" style={{ color: '#fca5a5' }}>
                  Delete Selected Videos
                </p>
                <p className="text-[11px]" style={{ color: 'rgba(252, 165, 165, 0.8)' }}>
                  Remove from Supabase database
                </p>
              </div>
            </button>
          </div>
        )}

        {/* TAB: EDIT VIDEO DETAILS */}
        {tab === 'edit' && singleVideo && (
          <form onSubmit={handleSaveEditDetails} className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Video Title
              </label>
              <input
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--ink)' }}>
                  Model
                </label>
                <input
                  type="text"
                  value={editModel}
                  onChange={(e) => setEditModel(e.target.value)}
                  placeholder="Creator name..."
                  className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--ink)' }}>
                  Quick Collection Tag
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditTags((prev) => toggleCategoryTagInCsv(prev, 'gay'))}
                    className="py-2 rounded-xl text-[11px] font-bold transition cursor-pointer"
                    style={
                      parseTagsList(editTags).some((t) => t.toLowerCase() === 'gay')
                        ? {
                            background: 'rgba(61, 243, 255, 0.16)',
                            border: '1px solid var(--cyan)',
                            color: 'var(--cyan)',
                          }
                        : {
                            background: 'var(--card)',
                            border: '1px solid var(--line)',
                            color: 'var(--sub)',
                          }
                    }
                  >
                    gay
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditTags((prev) => toggleCategoryTagInCsv(prev, 'straight'))}
                    className="py-2 rounded-xl text-[11px] font-bold transition cursor-pointer"
                    style={
                      parseTagsList(editTags).some((t) => ['straight', 'str8'].includes(t.toLowerCase()))
                        ? {
                            background: 'rgba(255, 62, 200, 0.16)',
                            border: '1px solid var(--pink)',
                            color: 'var(--pink)',
                          }
                        : {
                            background: 'var(--card)',
                            border: '1px solid var(--line)',
                            color: 'var(--sub)',
                          }
                    }
                  >
                    straight
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Tags <span className="font-normal" style={{ color: 'var(--sub)' }}>(comma-separated)</span>
              </label>
              <input
                type="text"
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                placeholder="gay, asian, bj"
                className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Video Embed URL(s) <span className="font-normal" style={{ color: 'var(--sub)' }}>(comma-separated)</span>
              </label>
              <textarea
                rows={2}
                value={editVideoUrl}
                onChange={(e) => setEditVideoUrl(e.target.value)}
                placeholder="https://vidara.so/e/..., https://bysejikuar.com/e/..."
                className="w-full rounded-xl px-3 py-2 text-[11px] font-mono outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Thumbnail Image URL
              </label>
              <input
                type="text"
                value={editThumbUrl}
                onChange={(e) => setEditThumbUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-xl px-3 py-2 text-[11px] font-mono outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
              {editThumbUrl && (
                <img
                  src={editThumbUrl}
                  alt="Thumbnail preview"
                  className="mt-2 w-36 aspect-video object-cover rounded-lg"
                  style={{ border: '1px solid var(--line)' }}
                />
              )}
            </div>

            {/* Server Host Status + Two-Step Backup & GitHub Runner Relay */}
            <div
              className="p-3 rounded-xl space-y-2.5"
              style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
            >
              <div className="flex items-center justify-between">
                <span className="font-orbitron text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--cyan)' }}>
                  // Server Host Status
                </span>
                <button
                  type="button"
                  onClick={() => checkVideoServerStatuses(editVideoUrl)}
                  disabled={checkingStatus}
                  className="inline-flex items-center gap-1 text-[11px] font-bold hover:underline cursor-pointer"
                  style={{ color: 'var(--pink)' }}
                >
                  <RefreshCw className={`w-3 h-3 ${checkingStatus ? 'animate-spin' : ''}`} />
                  {checkingStatus ? 'Checking...' : 'Check Status'}
                </button>
              </div>

              {checkingStatus && serverStatuses.length === 0 ? (
                <div className="flex items-center gap-2 text-[11px] py-1" style={{ color: 'var(--sub)' }}>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--cyan)' }} />
                  Checking host servers...
                </div>
              ) : serverStatuses.length === 0 ? (
                <p className="text-[11px]" style={{ color: 'var(--sub)' }}>No valid server URLs found.</p>
              ) : (
                <div className="space-y-1.5">
                  {serverStatuses.map((srv, idx) => (
                    <div
                      key={`${srv.url}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5"
                      style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
                    >
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span
                          className="font-orbitron text-[8.5px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0"
                          style={{
                            background: 'var(--card)',
                            border: '1px solid var(--line)',
                            color: 'var(--ink)',
                          }}
                        >
                          {srv.hostType}
                        </span>
                        <span className="text-[10px] font-mono truncate" style={{ color: 'var(--sub)' }}>
                          {srv.filecode || srv.url}
                        </span>
                      </div>

                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded shrink-0 border"
                        style={
                          srv.active === true
                            ? {
                                background: 'rgba(16, 185, 129, 0.14)',
                                borderColor: 'rgba(16, 185, 129, 0.45)',
                                color: '#6ee7b7',
                              }
                            : srv.active === false
                            ? {
                                background: 'rgba(255, 62, 200, 0.14)',
                                borderColor: 'var(--pink)',
                                color: 'var(--pink)',
                              }
                            : {
                                background: 'var(--card)',
                                borderColor: 'var(--line)',
                                color: 'var(--sub)',
                              }
                        }
                      >
                        {srv.active === true ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : srv.active === false ? (
                          <XCircle className="w-3 h-3" />
                        ) : null}
                        {srv.statusText}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {canManualRecover && (
                <div className="pt-2 space-y-2.5" style={{ borderTop: '1px solid var(--line)' }}>
                  <div>
                    <p className="text-[10.5px] font-bold mb-1.5" style={{ color: 'var(--sub)' }}>
                      Target Host (Remote Upload → Runner Fallback)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {targetHostOptions.map((opt) => {
                        const isSelected = selectedTargetHost === opt.hostType
                        return (
                          <button
                            key={opt.hostType}
                            type="button"
                            disabled={startingRelay || isRelayRunning}
                            onClick={() => {
                              setSelectedTargetHost(opt.hostType)
                              setRecoveryMsg(null)
                            }}
                            className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold uppercase transition cursor-pointer"
                            style={
                              isSelected
                                ? {
                                    background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                                    color: '#0d0221',
                                    border: '1px solid transparent',
                                  }
                                : {
                                    background: 'var(--bg)',
                                    color: 'var(--ink)',
                                    border: '1px solid var(--line)',
                                  }
                            }
                          >
                            {opt.hostType}
                            <span className="ml-1 opacity-75 font-normal">
                              ({opt.badge === 'dead' ? 'Dead' : 'Backup'})
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {canAutoBackup && recoverySource && (
                    <button
                      type="button"
                      disabled={startingRelay || isRelayRunning}
                      onClick={() => handleStartGitHubRelay(selectedTargetHost, false)}
                      className="w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                      style={{
                        background: 'rgba(245, 158, 11, 0.14)',
                        border: '1px solid rgba(245, 158, 11, 0.45)',
                        color: '#fcd34d',
                      }}
                    >
                      {startingRelay || isRelayRunning ? (
                        <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--cyan)' }} />
                      ) : (
                        <UploadCloud className="w-4 h-4" />
                      )}
                      Backup / Relay ({recoverySource.hostType.toUpperCase()} → {selectedTargetHost.toUpperCase()})
                    </button>
                  )}

                  {/* Manual Direct Raw Link -> Step 1 Remote / Step 2 Runner */}
                  <div
                    className="p-2.5 rounded-xl space-y-2"
                    style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
                  >
                    <label className="block text-[10.5px] font-bold" style={{ color: 'var(--ink)' }}>
                      Manual Raw Link (1DM) → {selectedTargetHost.toUpperCase()}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={manualRawUrl}
                        onChange={(e) => setManualRawUrl(e.target.value)}
                        placeholder="https://.../video.mp4 or .m3u8"
                        className="flex-1 rounded-lg px-2.5 py-1.5 text-[11px] font-mono outline-none focus:border-[var(--cyan)]"
                        style={{
                          background: 'var(--card)',
                          border: '1px solid var(--line)',
                          color: 'var(--ink)',
                        }}
                      />
                      <button
                        type="button"
                        disabled={startingRelay || isRelayRunning || !manualRawUrl.trim()}
                        onClick={() => handleStartGitHubRelay(selectedTargetHost, true)}
                        className="px-3 py-1.5 rounded-lg disabled:opacity-40 text-[11px] font-bold shrink-0 cursor-pointer"
                        style={{
                          background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                          color: '#0d0221',
                        }}
                      >
                        Relay
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Inline Recovery Message */}
              {recoveryMsg && (
                <div
                  className="p-2.5 rounded-lg border text-[11px] font-semibold"
                  style={renderStatusStyle(recoveryMsg.type)}
                >
                  {recoveryMsg.text}
                </div>
              )}

              {/* Live GitHub Runner Status Card */}
              {relayJob && (
                <div
                  className="p-2.5 rounded-xl space-y-1.5"
                  style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="font-orbitron text-[8.5px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0"
                        style={{
                          background: 'var(--card)',
                          border: '1px solid var(--line)',
                          color: 'var(--ink)',
                        }}
                      >
                        {relayJob.targetHost}
                      </span>
                      <span className="text-[10.5px] font-semibold truncate" style={{ color: 'var(--ink)' }}>
                        {relayJob.stepName}
                      </span>
                    </div>

                    {relayJob.status === 'completed' ? (
                      relayJob.conclusion === 'success' ? (
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-400 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Done
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-[10.5px] font-bold shrink-0"
                          style={{ color: 'var(--pink)' }}
                        >
                          <XCircle className="w-3.5 h-3.5" /> {relayJob.conclusion || 'Failed'}
                        </span>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 shrink-0">
                        <Loader2 className="w-3 h-3 animate-spin" style={{ color: 'var(--cyan)' }} />
                        {relayJob.status === 'queued' ? 'Queued' : 'Running'}
                      </span>
                    )}
                  </div>

                  {relayJob.htmlUrl && (
                    <a
                      href={relayJob.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-semibold hover:underline"
                      style={{ color: 'var(--cyan)' }}
                    >
                      <ExternalLink className="w-3 h-3" />
                      View GitHub Actions Run Log
                    </a>
                  )}
                </div>
              )}

              {areAllServersDead && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setTab('delete')}
                    className="w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                    style={{
                      background: 'rgba(239, 68, 68, 0.16)',
                      border: '1px solid rgba(239, 68, 68, 0.5)',
                      color: '#fca5a5',
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    All Servers Dead — Delete Video
                  </button>
                </div>
              )}
            </div>

            {statusMsg && (
              <div
                className="p-2.5 rounded-lg border text-xs font-semibold"
                style={renderStatusStyle(statusMsg.type)}
              >
                {statusMsg.text}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTab('menu')}
                disabled={busy || startingRelay}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                }}
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy || startingRelay || !editTitle.trim()}
                className="flex-1 py-2.5 rounded-xl hover:brightness-110 disabled:opacity-50 font-orbitron text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Changes
              </button>
            </div>
          </form>
        )}

        {/* TAB 1: DELETE */}
        {tab === 'delete' && (
          <div className="space-y-4">
            <div
              className="p-3.5 rounded-xl flex items-start gap-2.5"
              style={{
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
              }}
            >
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <p className="text-xs text-red-200 leading-relaxed">
                Are you sure you want to delete <strong>{modalVideos.length}</strong> video(s)? This cannot be undone.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTab('menu')}
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                }}
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleBulkDelete}
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Delete Now
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: MODEL */}
        {tab === 'model' && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Model / Creator Name
              </label>
              <input
                type="text"
                value={modelInput}
                onChange={(e) => setModelInput(e.target.value)}
                placeholder="Type model name..."
                className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
            </div>

            {models.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto modern-scroll">
                {models.map((m) => {
                  const selected = modelInput.trim().toLowerCase() === m.name.trim().toLowerCase()
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setModelInput(m.name)}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition"
                      style={
                        selected
                          ? {
                              background: 'rgba(255, 62, 200, 0.2)',
                              border: '1px solid var(--pink)',
                              color: 'var(--pink)',
                            }
                          : {
                              background: 'var(--card)',
                              border: '1px solid var(--line)',
                              color: 'var(--ink)',
                            }
                      }
                    >
                      {m.name}
                    </button>
                  )
                })}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTab('menu')}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                }}
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleAssignModel}
                disabled={busy || !modelInput.trim()}
                className="flex-1 py-2.5 rounded-xl font-orbitron text-[11px] font-bold cursor-pointer disabled:opacity-50"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {busy ? 'Saving...' : 'Save Model'}
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: TAGS */}
        {tab === 'tags' && (
          <div className="space-y-3">
            {existingTagsAcrossSelected.length > 0 && (
              <div>
                <p
                  className="font-orbitron text-[9.5px] font-bold uppercase tracking-wider mb-1.5"
                  style={{ color: 'var(--sub)' }}
                >
                  Existing Tags on Selected (tap to add)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {existingTagsAcrossSelected.map((existingTag) => (
                    <button
                      key={existingTag}
                      type="button"
                      onClick={() => setTagsInput((prev) => appendTagToCsv(prev, existingTag))}
                      className="px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer hover:border-[var(--cyan)] hover:text-[var(--cyan)]"
                      style={{
                        background: 'var(--card)',
                        border: '1px solid var(--line)',
                        color: 'var(--ink)',
                      }}
                    >
                      {existingTag}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p
                className="font-orbitron text-[9.5px] font-bold uppercase tracking-wider mb-1.5"
                style={{ color: 'var(--sub)' }}
              >
                Quick Collection Tag
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTagsInput((prev) => toggleCategoryTagInCsv(prev, 'gay'))}
                  className="py-2 rounded-xl text-xs font-bold transition cursor-pointer"
                  style={
                    parseTagsList(tagsInput).some((t) => t.toLowerCase() === 'gay')
                      ? {
                          background: 'rgba(61, 243, 255, 0.16)',
                          border: '1px solid var(--cyan)',
                          color: 'var(--cyan)',
                        }
                      : {
                          background: 'var(--card)',
                          border: '1px solid var(--line)',
                          color: 'var(--sub)',
                        }
                  }
                >
                  gay (GAYNly)
                </button>
                <button
                  type="button"
                  onClick={() => setTagsInput((prev) => toggleCategoryTagInCsv(prev, 'straight'))}
                  className="py-2 rounded-xl text-xs font-bold transition cursor-pointer"
                  style={
                    parseTagsList(tagsInput).some((t) => ['straight', 'str8'].includes(t.toLowerCase()))
                      ? {
                          background: 'rgba(255, 62, 200, 0.16)',
                          border: '1px solid var(--pink)',
                          color: 'var(--pink)',
                        }
                      : {
                          background: 'var(--card)',
                          border: '1px solid var(--line)',
                          color: 'var(--sub)',
                        }
                  }
                >
                  straight (STR8ers)
                </button>
              </div>
            </div>

            {modalVideos.length > 1 && (
              <div
                className="grid grid-cols-2 p-1 rounded-xl gap-1"
                style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
              >
                <button
                  type="button"
                  onClick={() => setTagSaveMode('append')}
                  className="py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer"
                  style={
                    tagSaveMode === 'append'
                      ? { background: 'var(--card)', color: 'var(--cyan)' }
                      : { color: 'var(--sub)' }
                  }
                >
                  Append Tags
                </button>
                <button
                  type="button"
                  onClick={() => setTagSaveMode('replace')}
                  className="py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer"
                  style={
                    tagSaveMode === 'replace'
                      ? { background: 'var(--card)', color: 'var(--cyan)' }
                      : { color: 'var(--sub)' }
                  }
                >
                  Replace All Tags
                </button>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                {tagSaveMode === 'replace'
                  ? 'Tags (comma-separated, without #)'
                  : 'Tags to Append (comma-separated, without #)'}
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="gay, asian, twink, hd"
                className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTab('menu')}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                }}
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleSaveTags}
                disabled={busy || (tagSaveMode === 'append' && !tagsInput.trim())}
                className="flex-1 py-2.5 rounded-xl font-orbitron text-[11px] font-bold cursor-pointer disabled:opacity-50"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {busy ? 'Saving...' : tagSaveMode === 'replace' ? 'Save Tags' : 'Add Tags'}
              </button>
            </div>
          </div>
        )}

        {/* TAB 4: BOOKMARK */}
        {tab === 'bookmark' && (
          <div className="space-y-3">
            <div
              className="grid grid-cols-2 p-1 rounded-xl gap-1"
              style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
            >
              <button
                type="button"
                onClick={() => setBookmarkPlatform('myvidster')}
                className="py-1.5 rounded-lg text-xs font-bold transition cursor-pointer"
                style={
                  bookmarkPlatform === 'myvidster'
                    ? { background: 'var(--card)', color: 'var(--cyan)' }
                    : { color: 'var(--sub)' }
                }
              >
                MyVidster
              </button>
              <button
                type="button"
                onClick={() => setBookmarkPlatform('x')}
                className="py-1.5 rounded-lg text-xs font-bold transition cursor-pointer"
                style={
                  bookmarkPlatform === 'x'
                    ? { background: 'var(--card)', color: 'var(--cyan)' }
                    : { color: 'var(--sub)' }
                }
              >
                X.com (Twitter)
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                Client Site Domain
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={siteUrl}
                  placeholder="https://www.gaynly.site"
                  onChange={(e) => {
                    const nextVal = e.target.value
                    setSiteUrl(nextVal)
                    setXTweetText(buildTweetText(modalVideos, nextVal))
                  }}
                  className="flex-1 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={handleSaveSiteUrl}
                  disabled={savingSiteUrl || !siteUrl.trim()}
                  className="px-2.5 py-1.5 rounded-lg hover:border-[var(--cyan)] disabled:opacity-40 text-[11px] font-bold shrink-0 cursor-pointer inline-flex items-center gap-1"
                  style={{
                    background: 'var(--card)',
                    border: '1px solid var(--line)',
                    color: 'var(--cyan)',
                  }}
                  title="Save Client Site Domain"
                >
                  {savingSiteUrl ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                  Save
                </button>
              </div>
            </div>

            {bookmarkPlatform === 'myvidster' ? (
              <div className="space-y-2.5">
                {mvAccounts.length === 0 ? (
                  <p
                    className="text-xs rounded-xl p-3"
                    style={{
                      background: 'rgba(245, 158, 11, 0.12)',
                      border: '1px solid rgba(245, 158, 11, 0.45)',
                      color: '#fcd34d',
                    }}
                  >
                    No MyVidster API credentials found. Add one in <strong>API Credentials</strong> first!
                  </p>
                ) : (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                        Account
                      </label>
                      <select
                        value={selectedAccountId}
                        onChange={(e) => setSelectedAccountId(e.target.value)}
                        className="w-full rounded-lg px-2.5 py-1.5 text-xs outline-none"
                        style={inputStyle}
                      >
                        {mvAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.label} ({acc.client_id})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold" style={{ color: 'var(--sub)' }}>
                          Channel <span style={{ color: 'var(--pink)' }}>*</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setChannelModalOpen(true)}
                          className="text-[11px] font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
                          style={{ color: 'var(--cyan)' }}
                        >
                          <Plus className="w-3 h-3" /> Add Channel URL
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={selectedChannelId}
                          onChange={(e) => setSelectedChannelId(e.target.value)}
                          className="flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold outline-none"
                          style={inputStyle}
                        >
                          {mvChannels.length === 0 && (
                            <option value="">No channels yet — click &ldquo;+ Add Channel URL&rdquo;</option>
                          )}
                          {mvChannels.map((ch) => (
                            <option key={ch.id} value={ch.channel_id}>
                              {ch.name}
                            </option>
                          ))}
                        </select>

                        {selectedChannelId && (
                          <button
                            type="button"
                            onClick={() => handleDeleteChannel(selectedChannelId)}
                            className="p-1.5 rounded-lg cursor-pointer"
                            style={{
                              background: 'rgba(239, 68, 68, 0.16)',
                              border: '1px solid rgba(239, 68, 68, 0.45)',
                              color: '#fca5a5',
                            }}
                            title="Delete Selected Channel"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                        Visibility (MyVidster)
                      </label>
                      <select
                        value={privacy}
                        onChange={(e) => setPrivacy(e.target.value as '2' | '0' | '1')}
                        className="w-full rounded-lg px-2.5 py-1.5 text-xs outline-none"
                        style={inputStyle}
                      >
                        <option value="2">Adult Public (Recommended)</option>
                        <option value="0">Family-Friendly Public</option>
                        <option value="1">Private (Owner-Only)</option>
                      </select>
                    </div>

                    {mvProgress && (
                      <div
                        className="p-2.5 rounded-lg text-[11px] font-semibold"
                        style={{
                          background: 'rgba(61, 243, 255, 0.12)',
                          border: '1px solid rgba(61, 243, 255, 0.45)',
                          color: 'var(--cyan)',
                        }}
                      >
                        {mvProgress}
                      </div>
                    )}
                  </>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setTab('menu')}
                    disabled={busy}
                    className="flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                    style={{
                      background: 'var(--card)',
                      border: '1px solid var(--line)',
                      color: 'var(--ink)',
                    }}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleMyVidsterQueue}
                    disabled={busy || mvAccounts.length === 0 || !selectedChannelId || !siteUrl.trim()}
                    className="flex-1 py-2.5 rounded-xl hover:brightness-110 disabled:opacity-50 font-orbitron text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{
                      background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                      color: '#0d0221',
                    }}
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bookmark className="w-4 h-4" />}
                    Start Bookmark
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <textarea
                  rows={5}
                  value={xTweetText}
                  onChange={(e) => setXTweetText(e.target.value)}
                  className="w-full rounded-xl p-2.5 text-xs outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('menu')}
                    className="flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                    style={{
                      background: 'var(--card)',
                      border: '1px solid var(--line)',
                      color: 'var(--ink)',
                    }}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handlePostToX}
                    disabled={!siteUrl.trim()}
                    className="flex-1 py-2.5 rounded-xl font-orbitron text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    style={{
                      background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                      color: '#0d0221',
                    }}
                  >
                    <ExternalLink className="w-4 h-4" />
                    Post to X.com
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ONE-STEP PASTE MYVIDSTER CHANNEL URL MODAL */}
      {channelModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(6, 1, 18, 0.8)' }}
        >
          <form
            onSubmit={handleAddChannelByUrl}
            className="rounded-2xl max-w-sm w-full p-4 space-y-3"
            style={{
              background: 'var(--bg2)',
              border: '1px solid var(--line)',
              boxShadow: '0 0 28px rgba(61, 243, 255, 0.18)',
            }}
          >
            <div
              className="flex items-center justify-between pb-2"
              style={{ borderBottom: '1px solid var(--line)' }}
            >
              <h4
                className="font-orbitron text-xs font-bold flex items-center gap-1.5"
                style={{ color: 'var(--cyan)' }}
              >
                <Link2 className="w-4 h-4" />
                Paste Channel Link
              </h4>
              <button
                type="button"
                onClick={() => setChannelModalOpen(false)}
                className="sidebar-close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                MyVidster Channel URL
              </label>
              <input
                type="text"
                required
                autoFocus
                placeholder="https://www.myvidster.com/channel/4933155/Str8"
                value={channelUrlInput}
                onChange={(e) => setChannelUrlInput(e.target.value)}
                className="w-full rounded-lg px-2.5 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
              <p className="text-[10px] mt-1" style={{ color: 'var(--sub)' }}>
                Auto-extracts the ID and Channel Name (e.g. &ldquo;Str8&rdquo;) and saves to Supabase.
              </p>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setChannelModalOpen(false)}
                className="flex-1 py-2 rounded-xl text-xs font-bold cursor-pointer"
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingChannel || !channelUrlInput.trim()}
                className="flex-1 py-2 rounded-xl font-orbitron text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {savingChannel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Add Channel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}