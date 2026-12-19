'use client'

import { useState, useEffect, useRef } from 'react'
import TopBar from '@/app/components/TopBar'
import Sidebar from '@/app/components/Sidebar'
import {
  Zap,
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  Plus,
  ExternalLink,
  X,
  ChevronDown,
  AlertTriangle,
} from 'lucide-react'

interface HostApiItem {
  id: number
  label: string
  host_type: string
  is_active: boolean
}

interface HostDomainItem {
  id: number
  domain: string
  host_type: string
  is_active: boolean
}

interface HostFolder {
  fld_id: string
  name: string
}

interface InjectJob {
  jobId: string
  groupId: string
  apiId: number
  hostLabel: string
  hostType: string
  sourceUrl: string
  fldId: string
  status: 'injecting' | 'processing' | 'ready' | 'error'
  filecode?: string
  embedUrl?: string
  title?: string
  thumbnail?: string
  duration?: string
  progress?: number
  hostStatusText?: string
  renamed?: boolean
  error?: string
  debugText?: string
}

interface InjectGroup {
  groupId: string
  sourceUrl: string
  customTitle: string
  targetSection: 'gay' | 'straight'
  extraTags: string
  customModel: string
  published: boolean
  publishing?: boolean
}

function isTransferCode(code?: string): boolean {
  return Boolean(code && /^ru[a-z0-9_-]+$/i.test(code.trim()))
}

function needsPolling(j: InjectJob): boolean {
  if (!j.filecode) return false
  if (j.status === 'processing') return true
  if (j.status === 'ready' && isTransferCode(j.filecode)) return true
  if (
    j.status === 'ready' &&
    !j.renamed &&
    Boolean(j.title) &&
    j.title !== 'Remote Video'
  ) {
    return true
  }
  return false
}

function parseExtraTagsList(raw: string): string[] {
  return raw
    .split(',')
    .map((t) => t.trim().replace(/^#/, ''))
    .filter(Boolean)
}

function toggleTagInCsv(currentCsv: string, tagToToggle: string): string {
  const list = parseExtraTagsList(currentCsv)
  const exists = list.some((t) => t.toLowerCase() === tagToToggle.toLowerCase())
  if (exists) {
    return list.filter((t) => t.toLowerCase() !== tagToToggle.toLowerCase()).join(', ')
  }
  return [...list, tagToToggle].join(', ')
}

function buildTagsWithSection(section: 'gay' | 'straight', extraTags: string): string {
  const parts = extraTags
    .split(',')
    .map((t) => t.trim().replace(/^#/, ''))
    .filter((t) => {
      if (!t) return false
      const l = t.toLowerCase()
      return l !== 'gay' && l !== 'straight' && l !== 'str8'
    })

  const seen = new Set<string>([section])
  const uniqueExtras: string[] = []
  for (const p of parts) {
    const l = p.toLowerCase()
    if (!seen.has(l)) {
      seen.add(l)
      uniqueExtras.push(p)
    }
  }

  return [section, ...uniqueExtras].join(', ')
}

export default function RemoteInjectPage() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [hostApis, setHostApis] = useState<HostApiItem[]>([])
  const [activeDomains, setActiveDomains] = useState<HostDomainItem[]>([])
  const [selectedApiIds, setSelectedApiIds] = useState<number[]>([])
  const [foldersByApi, setFoldersByApi] = useState<Record<number, HostFolder[]>>({})
  const [loadingFoldersByApi, setLoadingFoldersByApi] = useState<Record<number, boolean>>({})
  const [selectedFolderByApi, setSelectedFolderByApi] = useState<Record<number, string>>({})
  const [openDropdownApiId, setOpenDropdownApiId] = useState<number | null>(null)

  const [folderModalApi, setFolderModalApi] = useState<HostApiItem | null>(null)
  const [newFolderName, setNewFolderName] = useState('')
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [folderError, setFolderError] = useState<string | null>(null)

  // Available Tags & Models for Dropdowns
  const [availableTags, setAvailableTags] = useState<string[]>([])
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [showTagsDropdown, setShowTagsDropdown] = useState(false)
  const [showModelDropdown, setShowModelDropdown] = useState(false)

  const [urlsInput, setUrlsInput] = useState('')
  const [customTitle, setCustomTitle] = useState('')
  const [targetSection, setTargetSection] = useState<'gay' | 'straight'>('gay')
  const [extraTags, setExtraTags] = useState('')
  const [customModel, setCustomModel] = useState('')
  const [isInjecting, setIsInjecting] = useState(false)
  const [groups, setGroups] = useState<InjectGroup[]>([])
  const [jobs, setJobs] = useState<InjectJob[]>([])
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const jobsRef = useRef<InjectJob[]>([])
  jobsRef.current = jobs

  useEffect(() => {
    Promise.all([
      fetch('/api/host-apis').then((r) => r.json()).catch(() => []),
      fetch('/api/host-domains').then((r) => r.json()).catch(() => []),
    ])
      .then(([apisData, domainsData]) => {
        if (Array.isArray(apisData)) {
          const validHosts = apisData.filter(
            (a: HostApiItem) => a.host_type !== 'myvidster' && a.is_active
          )
          setHostApis(validHosts)
          if (validHosts.length > 0) {
            setSelectedApiIds(validHosts.map((h: HostApiItem) => h.id))
            validHosts.forEach((h: HostApiItem) => loadFolders(h.id))
          }
        }
        if (Array.isArray(domainsData)) {
          setActiveDomains(domainsData.filter((d: HostDomainItem) => d.is_active))
        }
      })
      .catch(() => {})

    Promise.all([
      fetch('/api/models').then((r) => r.json()).catch(() => []),
      fetch('/api/videos').then((r) => r.json()).catch(() => []),
    ])
      .then(([modelsData, videosData]) => {
        const modelMap = new Map<string, string>()
        if (Array.isArray(modelsData)) {
          for (const m of modelsData) {
            const name = String(m?.name || '').trim()
            if (name && !modelMap.has(name.toLowerCase())) {
              modelMap.set(name.toLowerCase(), name)
            }
          }
        }

        const tagMap = new Map<string, string>()
        if (Array.isArray(videosData)) {
          for (const v of videosData) {
            const vModel = String(v?.model || '').trim()
            if (vModel && !modelMap.has(vModel.toLowerCase())) {
              modelMap.set(vModel.toLowerCase(), vModel)
            }
            const rawTags = String(v?.tags || '')
            for (const part of rawTags.split(',')) {
              const clean = part.trim().replace(/^#/, '')
              const lower = clean.toLowerCase()
              if (
                clean &&
                lower !== 'gay' &&
                lower !== 'straight' &&
                lower !== 'str8' &&
                !tagMap.has(lower)
              ) {
                tagMap.set(lower, clean)
              }
            }
          }
        }

        setAvailableModels(Array.from(modelMap.values()).sort((a, b) => a.localeCompare(b)))
        setAvailableTags(Array.from(tagMap.values()).sort((a, b) => a.localeCompare(b)))
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('[data-folder-dropdown]')) {
        setOpenDropdownApiId(null)
      }
      if (!target.closest('[data-tags-dropdown]')) {
        setShowTagsDropdown(false)
      }
      if (!target.closest('[data-model-dropdown]')) {
        setShowModelDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const loadFolders = async (apiId: number) => {
    setLoadingFoldersByApi((prev) => ({ ...prev, [apiId]: true }))
    try {
      const res = await fetch(`/api/host-proxy?apiId=${apiId}&fldId=0`)
      if (res.ok) {
        const data = await res.json()
        const list: HostFolder[] = (data.allFolders || data.folders || []).sort(
          (a: HostFolder, b: HostFolder) => a.name.localeCompare(b.name)
        )
        setFoldersByApi((prev) => ({ ...prev, [apiId]: list }))
      }
    } catch {
      // silent
    }
    setLoadingFoldersByApi((prev) => ({ ...prev, [apiId]: false }))
  }

  const toggleHostSelect = (id: number) => {
    setSelectedApiIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!folderModalApi || !newFolderName.trim()) return

    setCreatingFolder(true)
    setFolderError(null)
    try {
      const res = await fetch('/api/host-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_folder',
          apiId: folderModalApi.id,
          name: newFolderName.trim(),
          parentId: '0',
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to create folder')

      const targetApiId = folderModalApi.id
      await loadFolders(targetApiId)

      if (data.fld_id) {
        setSelectedFolderByApi((prev) => ({ ...prev, [targetApiId]: data.fld_id }))
      }

      setNewFolderName('')
      setFolderModalApi(null)
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Folder creation failed')
    }
    setCreatingFolder(false)
  }

  const pollSingleJob = async (job: InjectJob): Promise<boolean> => {
    let hitRateLimit = false
    try {
      const params = new URLSearchParams({
        apiId: String(job.apiId),
        filecode: job.filecode || '',
        title: job.title || '',
        fldId: job.fldId || '0',
        needsRename: job.renamed ? '0' : '1',
      })
      const res = await fetch(`/api/remote-inject?${params.toString()}`)
      if (res.status === 429) {
        hitRateLimit = true
      } else if (res.ok) {
        const data = await res.json()
        if (data.rateLimited) {
          hitRateLimit = true
        }
        setJobs((prev) =>
          prev.map((item) => {
            if (item.jobId !== job.jobId) return item
            if (data.rateLimited) {
              return {
                ...item,
                hostStatusText: 'Rate-limited (429), retrying in 18s...',
              }
            }
            if (data.failed) {
              return {
                ...item,
                status: 'error',
                error: data.error || 'Remote upload failed on host',
              }
            }
            const nextCode = data.filecode || item.filecode
            const nextEmbed = data.embedUrl || (isTransferCode(nextCode) ? '' : item.embedUrl)
            return {
              ...item,
              filecode: nextCode,
              progress: data.progress ?? item.progress,
              hostStatusText: data.status || item.hostStatusText,
              renamed: item.renamed || Boolean(data.renamed),
              thumbnail: data.thumbnail || item.thumbnail,
              duration: data.duration || item.duration,
              embedUrl: nextEmbed,
              status: data.ready && !isTransferCode(nextCode) ? 'ready' : 'processing',
            }
          })
        )
      }
    } catch {
      // keep polling
    }
    return hitRateLimit
  }

  const hasPollingJobs = jobs.some(needsPolling)

  useEffect(() => {
    if (!hasPollingJobs) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const runPollCycle = async (delayMs: number) => {
      timer = setTimeout(async () => {
        if (cancelled) return
        const activeJobs = jobsRef.current.filter(needsPolling)
        if (activeJobs.length === 0) return

        let anyRateLimited = false
        for (const job of activeJobs) {
          if (cancelled) return
          const limited = await pollSingleJob(job)
          if (limited) anyRateLimited = true
          await new Promise((r) => setTimeout(r, 250))
        }

        if (!cancelled) {
          runPollCycle(anyRateLimited ? 18000 : 8000)
        }
      }, delayMs)
    }

    runPollCycle(6000)

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [hasPollingJobs])

  const runSingleHostInject = async (
    groupId: string,
    apiId: number,
    link: string,
    overrideTitle: string
  ) => {
    const apiObj = hostApis.find((a) => a.id === apiId)
    const fldId = selectedFolderByApi[apiId] || '0'
    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

    setJobs((prev) => [
      {
        jobId,
        groupId,
        apiId,
        hostLabel: apiObj?.label || 'Host',
        hostType: apiObj?.host_type || '',
        sourceUrl: link,
        fldId,
        title: overrideTitle || undefined,
        status: 'injecting',
      },
      ...prev,
    ])

    try {
      const res = await fetch('/api/remote-inject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: link,
          apiId,
          fldId,
          customTitle: overrideTitle,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        setJobs((prev) =>
          prev.map((item) =>
            item.jobId === jobId
              ? {
                  ...item,
                  status: 'error',
                  error: data.error || 'Injection failed',
                  debugText: data.debug ? JSON.stringify(data.debug) : undefined,
                }
              : item
          )
        )
        return
      }

      setJobs((prev) =>
        prev.map((item) =>
          item.jobId === jobId
            ? {
                ...item,
                status: 'processing',
                filecode: data.filecode,
                embedUrl: data.embedUrl || '',
                title: data.title,
                thumbnail: data.thumbnail,
                progress: 0,
                hostStatusText: isTransferCode(data.filecode) ? 'transferring' : 'queued',
                renamed: data.hostType === 'vidara',
              }
            : item
        )
      )
    } catch (err) {
      setJobs((prev) =>
        prev.map((item) =>
          item.jobId === jobId
            ? {
                ...item,
                status: 'error',
                error: err instanceof Error ? err.message : 'Failed',
              }
            : item
        )
      )
    }
  }

  const handleStartInject = async (e: React.FormEvent) => {
    e.preventDefault()
    const links = urlsInput
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)

    if (links.length === 0 || selectedApiIds.length === 0) return

    setIsInjecting(true)
    setShowTagsDropdown(false)
    setShowModelDropdown(false)

    const snapshotSection = targetSection
    const snapshotExtraTags = extraTags
    const snapshotModel = customModel

    for (const link of links) {
      const groupId = `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      const titleForLink = links.length === 1 ? customTitle : ''

      setGroups((prev) => [
        {
          groupId,
          sourceUrl: link,
          customTitle: titleForLink,
          targetSection: snapshotSection,
          extraTags: snapshotExtraTags,
          customModel: snapshotModel,
          published: false,
        },
        ...prev,
      ])

      const sortedApiIds = [...selectedApiIds].sort((a, b) => {
        const ha = hostApis.find((x) => x.id === a)?.host_type || ''
        const hb = hostApis.find((x) => x.id === b)?.host_type || ''
        if (ha === 'vidara' && hb !== 'vidara') return -1
        if (hb === 'vidara' && ha !== 'vidara') return 1
        return 0
      })

      await Promise.all(
        sortedApiIds.map((apiId) => runSingleHostInject(groupId, apiId, link, titleForLink))
      )
    }

    setIsInjecting(false)
    setUrlsInput('')
    setCustomTitle('')
  }

  const handleUpdateGroupSection = (groupId: string, nextSection: 'gay' | 'straight') => {
    setGroups((prev) =>
      prev.map((g) => (g.groupId === groupId ? { ...g, targetSection: nextSection } : g))
    )
  }

  const handlePublishGroup = async (group: InjectGroup) => {
    const groupJobs = jobs.filter(
      (j) => j.groupId === group.groupId && Boolean(j.embedUrl) && !isTransferCode(j.filecode)
    )
    if (groupJobs.length === 0) return

    const vidaraJob = groupJobs.find((j) => j.hostType === 'vidara')
    const byseJob = groupJobs.find((j) => j.hostType === 'byse')
    const otherJobs = groupJobs.filter((j) => j.hostType !== 'vidara' && j.hostType !== 'byse')

    const orderedUrls = [
      ...(vidaraJob?.embedUrl ? [vidaraJob.embedUrl] : []),
      ...(byseJob?.embedUrl ? [byseJob.embedUrl] : []),
      ...otherJobs.map((o) => o.embedUrl || '').filter(Boolean),
    ]

    const finalTitle =
      group.customTitle ||
      vidaraJob?.title ||
      byseJob?.title ||
      groupJobs[0]?.title ||
      'Remote Uploaded Video'

    const finalDuration =
      vidaraJob?.duration ||
      byseJob?.duration ||
      otherJobs.find((o) => o.duration)?.duration ||
      'HD'
    const finalTags = buildTagsWithSection(group.targetSection, group.extraTags)

    setGroups((prev) =>
      prev.map((g) => (g.groupId === group.groupId ? { ...g, publishing: true } : g))
    )

    try {
      const res = await fetch('/api/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: finalTitle,
          video_url: orderedUrls.join(','),
          thumbnail_url: '',
          duration: finalDuration,
          model: group.customModel.trim(),
          tags: finalTags,
          section: group.targetSection,
        }),
      })
      if (res.ok) {
        if (group.customModel.trim()) {
          const cleanM = group.customModel.trim()
          setAvailableModels((prev) =>
            prev.some((m) => m.toLowerCase() === cleanM.toLowerCase())
              ? prev
              : [...prev, cleanM].sort((a, b) => a.localeCompare(b))
          )
        }
        const newExtras = parseExtraTagsList(group.extraTags).filter(
          (t) => !['gay', 'straight', 'str8'].includes(t.toLowerCase())
        )
        if (newExtras.length > 0) {
          setAvailableTags((prev) => {
            const next = [...prev]
            for (const t of newExtras) {
              if (!next.some((x) => x.toLowerCase() === t.toLowerCase())) next.push(t)
            }
            return next.sort((a, b) => a.localeCompare(b))
          })
        }

        setGroups((prev) =>
          prev.map((g) =>
            g.groupId === group.groupId ? { ...g, published: true, publishing: false } : g
          )
        )
        return
      }
    } catch {
      // silent
    }

    setGroups((prev) =>
      prev.map((g) => (g.groupId === group.groupId ? { ...g, publishing: false } : g))
    )
  }

  const handleCloneToVidara = async (group: InjectGroup) => {
    const vidaraApi = hostApis.find((a) => a.host_type === 'vidara')
    if (!vidaraApi) {
      alert('No active Vidara API found in API Credentials.')
      return
    }
    await runSingleHostInject(group.groupId, vidaraApi.id, group.sourceUrl, group.customTitle)
  }

  const hasActiveVidaraDom = activeDomains.some((d) => d.host_type === 'vidara')
  const hasActiveByseDom = activeDomains.some((d) => d.host_type === 'byse')

  const selectedTagSet = new Set(parseExtraTagsList(extraTags).map((t) => t.toLowerCase()))

  const filteredGroups = groups.filter((g) => {
    if (!searchQuery) return true
    const gJobs = jobs.filter((j) => j.groupId === g.groupId)
    return (
      g.sourceUrl.toLowerCase().includes(searchQuery.toLowerCase()) ||
      g.customTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
      gJobs.some((j) => j.title?.toLowerCase().includes(searchQuery.toLowerCase()))
    )
  })

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#0B0E14] pb-16 transition-colors">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <main className="max-w-4xl w-full mx-auto px-3 sm:px-6 py-4 flex-1">
        <div className="mb-3">
          <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-[#EE6C4D]" />
            Remote Inject to Hosts
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400">
            Supports X.com, Reddit, Bluesky, RedGIFs, Streamable, direct MP4/M3U8 & webpages
          </p>
        </div>

        {(!hasActiveVidaraDom || !hasActiveByseDom) && (
          <div className="mb-3 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <strong>Rotated Embed Domain Reminder:</strong> Set your active{' '}
              {!hasActiveVidaraDom && 'Vidara'} {!hasActiveVidaraDom && !hasActiveByseDom && '&'}{' '}
              {!hasActiveByseDom && 'Byse'} rotated subdomain inside{' '}
              <strong>API Credentials → Embed Domains</strong>.
            </div>
          </div>
        )}

        {hostApis.length === 0 ? (
          <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-white/15 text-center text-xs text-slate-500 dark:text-zinc-400">
            No active host APIs found. Add them in <strong>API Credentials</strong> first!
          </div>
        ) : (
          <form
            onSubmit={handleStartInject}
            className="bg-slate-50 dark:bg-[#121826] border border-slate-200/80 dark:border-white/10 rounded-2xl p-3 sm:p-4 space-y-3 mb-5"
          >
            {/* Compact 2-Column 1-Row Target Hosts & Folder Picker */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                Target Hosts & Folder
              </label>
              <div className="grid grid-cols-2 gap-2">
                {hostApis.map((api) => {
                  const isChecked = selectedApiIds.includes(api.id)
                  const folders = foldersByApi[api.id] || []
                  const activeFldId = selectedFolderByApi[api.id] || '0'
                  const activeFolderObj = folders.find((f) => f.fld_id === activeFldId)
                  const activeFolderName =
                    activeFldId === '0' ? 'Root' : activeFolderObj?.name || 'Root'
                  const isFoldersLoading = loadingFoldersByApi[api.id]
                  const isDropdownOpen = openDropdownApiId === api.id

                  return (
                    <div
                      key={api.id}
                      data-folder-dropdown
                      className={`p-2 rounded-xl border transition relative min-w-0 ${
                        isChecked
                          ? 'bg-white dark:bg-[#0D1119] border-[#182238] dark:border-[#EE6C4D]/60 shadow-xs'
                          : 'bg-slate-100/60 dark:bg-[#161D2C]/50 border-slate-200 dark:border-white/10 opacity-70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-slate-900 dark:text-white min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleHostSelect(api.id)}
                            className="accent-[#EE6C4D] w-3.5 h-3.5 rounded shrink-0"
                          />
                          <span className="truncate">{api.label}</span>
                        </label>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setFolderError(null)
                              setNewFolderName('')
                              setFolderModalApi(api)
                            }}
                            className="p-1 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-zinc-300 transition cursor-pointer"
                            title="Create New Folder"
                          >
                            <FolderPlus className="w-3 h-3 text-[#EE6C4D]" />
                          </button>

                          <button
                            type="button"
                            onClick={() => loadFolders(api.id)}
                            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
                            title="Refresh Folders"
                          >
                            <RefreshCw className={`w-3 h-3 ${isFoldersLoading ? 'animate-spin' : ''}`} />
                          </button>
                        </div>
                      </div>

                      {isChecked && (
                        <div className="mt-1.5 relative">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenDropdownApiId(isDropdownOpen ? null : api.id)
                            }
                            className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-[#161D2C] hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-[11px] font-medium text-slate-800 dark:text-zinc-200 transition cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5 truncate">
                              <Folder className="w-3 h-3 text-amber-500 shrink-0" />
                              <span className="truncate">{activeFolderName}</span>
                            </span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                                isDropdownOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {isDropdownOpen && (
                            <div className="absolute left-0 right-0 min-w-[165px] top-full mt-1 z-30 bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-xl shadow-xl p-1 max-h-48 overflow-y-auto modern-scroll space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedFolderByApi((prev) => ({ ...prev, [api.id]: '0' }))
                                  setOpenDropdownApiId(null)
                                }}
                                className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                                  activeFldId === '0'
                                    ? 'bg-[#182238] text-white'
                                    : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/10'
                                }`}
                              >
                                <span className="flex items-center gap-1.5 truncate">
                                  {activeFldId === '0' ? (
                                    <FolderOpen className="w-3 h-3 text-[#EE6C4D] shrink-0" />
                                  ) : (
                                    <Folder className="w-3 h-3 text-amber-500 shrink-0" />
                                  )}
                                  Root
                                </span>
                                {activeFldId === '0' && (
                                  <Check className="w-3 h-3 text-[#EE6C4D] shrink-0" />
                                )}
                              </button>

                              {folders.map((fl) => {
                                const isActive = activeFldId === fl.fld_id
                                return (
                                  <button
                                    key={fl.fld_id}
                                    type="button"
                                    onClick={() => {
                                      setSelectedFolderByApi((prev) => ({
                                        ...prev,
                                        [api.id]: fl.fld_id,
                                      }))
                                      setOpenDropdownApiId(null)
                                    }}
                                    className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                                      isActive
                                        ? 'bg-[#182238] text-white'
                                        : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/10'
                                    }`}
                                  >
                                    <span className="flex items-center gap-1.5 truncate">
                                      {isActive ? (
                                        <FolderOpen className="w-3 h-3 text-[#EE6C4D] shrink-0" />
                                      ) : (
                                        <Folder className="w-3 h-3 text-amber-500 shrink-0" />
                                      )}
                                      <span className="truncate">{fl.name}</span>
                                    </span>
                                    {isActive && (
                                      <Check className="w-3 h-3 text-[#EE6C4D] shrink-0" />
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Compact Pre-Tagging + Extra Tags (with Dropdown) + Model (with Dropdown) */}
            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-zinc-300 mb-1">
                  Collection (Pre-Tag)
                </label>
                <div className="grid grid-cols-2 bg-slate-200/70 dark:bg-[#161D2C] p-1 rounded-xl gap-1">
                  <button
                    type="button"
                    onClick={() => setTargetSection('gay')}
                    className={`py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      targetSection === 'gay'
                        ? 'bg-[#EE6C4D] text-white shadow-sm'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    GAYNly (gay)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetSection('straight')}
                    className={`py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      targetSection === 'straight'
                        ? 'bg-sky-500 text-white shadow-sm'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    STR8ers (straight)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {/* Extra Tags Input + Dropdown */}
                <div className="relative" data-tags-dropdown>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-zinc-300 mb-1">
                    Extra Tags
                  </label>
                  <div className="flex items-center bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-xl focus-within:border-[#182238] dark:focus-within:border-white/30 overflow-hidden">
                    <input
                      type="text"
                      value={extraTags}
                      onChange={(e) => setExtraTags(e.target.value)}
                      placeholder="asian, bj, hd"
                      className="w-full min-w-0 bg-transparent px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setShowModelDropdown(false)
                        setShowTagsDropdown((prev) => !prev)
                      }}
                      title="Select from available tags"
                      aria-label="Select from available tags"
                      className="px-2 py-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white border-l border-slate-200 dark:border-white/10 shrink-0 cursor-pointer"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          showTagsDropdown ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {showTagsDropdown && (
                    <div className="absolute left-0 min-w-[200px] sm:w-full top-full mt-1 z-30 bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-xl shadow-xl p-1 max-h-52 overflow-y-auto modern-scroll space-y-0.5">
                      {availableTags.length === 0 ? (
                        <p className="text-[11px] text-slate-400 dark:text-zinc-500 px-2.5 py-2">
                          No existing tags found yet.
                        </p>
                      ) : (
                        availableTags.map((tag) => {
                          const isSelected = selectedTagSet.has(tag.toLowerCase())
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => setExtraTags((prev) => toggleTagInCsv(prev, tag))}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                                isSelected
                                  ? 'bg-[#EE6C4D]/15 text-[#EE6C4D] font-semibold'
                                  : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/10'
                              }`}
                            >
                              <span className="truncate">{tag}</span>
                              {isSelected && <Check className="w-3 h-3 shrink-0" />}
                            </button>
                          )
                        })
                      )}
                    </div>
                  )}
                </div>

                {/* Model Input + Dropdown */}
                <div className="relative" data-model-dropdown>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-zinc-300 mb-1">
                    Model
                  </label>
                  <div className="flex items-center bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-xl focus-within:border-[#182238] dark:focus-within:border-white/30 overflow-hidden">
                    <input
                      type="text"
                      value={customModel}
                      onChange={(e) => setCustomModel(e.target.value)}
                      placeholder="Creator name..."
                      className="w-full min-w-0 bg-transparent px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setShowTagsDropdown(false)
                        setShowModelDropdown((prev) => !prev)
                      }}
                      title="Select from available models"
                      aria-label="Select from available models"
                      className="px-2 py-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white border-l border-slate-200 dark:border-white/10 shrink-0 cursor-pointer"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          showModelDropdown ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {showModelDropdown && (
                    <div className="absolute right-0 min-w-[200px] sm:w-full top-full mt-1 z-30 bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-xl shadow-xl p-1 max-h-52 overflow-y-auto modern-scroll space-y-0.5">
                      {availableModels.length === 0 ? (
                        <p className="text-[11px] text-slate-400 dark:text-zinc-500 px-2.5 py-2">
                          No saved models found yet.
                        </p>
                      ) : (
                        availableModels.map((mName) => {
                          const isSelected =
                            customModel.trim().toLowerCase() === mName.toLowerCase()
                          return (
                            <button
                              key={mName}
                              type="button"
                              onClick={() => {
                                setCustomModel(isSelected ? '' : mName)
                                setShowModelDropdown(false)
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                                isSelected
                                  ? 'bg-[#800020] text-white font-semibold'
                                  : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/10'
                              }`}
                            >
                              <span className="truncate">{mName}</span>
                              {isSelected && <Check className="w-3 h-3 shrink-0" />}
                            </button>
                          )
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-zinc-300 mb-1">
                Video / Post URLs (One per line)
              </label>
              <textarea
                rows={3}
                required
                value={urlsInput}
                onChange={(e) => setUrlsInput(e.target.value)}
                placeholder={'https://x.com/user/status/123456\nhttps://www.redgifs.com/watch/...\nhttps://example.com/video.mp4'}
                className="w-full bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-xl p-2.5 text-xs font-mono text-slate-900 dark:text-zinc-100 outline-none focus:border-[#182238] dark:focus:border-white/30 modern-scroll"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-zinc-300 mb-1">
                Custom Title (Optional — for single URL)
              </label>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Leave blank to auto-extract title..."
                className="w-full bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-100 outline-none focus:border-[#182238] dark:focus:border-white/30"
              />
            </div>

            <button
              type="submit"
              disabled={isInjecting || selectedApiIds.length === 0 || !urlsInput.trim()}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#EE6C4D] hover:opacity-90 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {isInjecting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Zap className="w-4 h-4" />
              )}
              Start Remote Inject ({targetSection === 'straight' ? 'STR8ers' : 'GAYNly'})
            </button>
          </form>
        )}

        {filteredGroups.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Injection Queue ({filteredGroups.length} video{filteredGroups.length > 1 ? 's' : ''})
            </h2>

            <div className="max-h-[480px] overflow-y-auto modern-scroll space-y-3 pr-1">
              {filteredGroups.map((group) => {
                const groupJobs = jobs.filter((j) => j.groupId === group.groupId)
                const vidaraJob = groupJobs.find((j) => j.hostType === 'vidara')
                const byseJob = groupJobs.find((j) => j.hostType === 'byse')
                const hasVidaraSuccess = Boolean(vidaraJob?.embedUrl)
                const hasAnySuccess = groupJobs.some(
                  (j) => Boolean(j.embedUrl) && !isTransferCode(j.filecode)
                )
                const stillResolvingTransfers = groupJobs.some(
                  (j) => j.status === 'processing' && isTransferCode(j.filecode)
                )
                const displayTitle =
                  group.customTitle ||
                  vidaraJob?.title ||
                  byseJob?.title ||
                  groupJobs[0]?.title ||
                  group.sourceUrl

                return (
                  <div
                    key={group.groupId}
                    className="bg-white dark:bg-[#121826] border border-slate-200 dark:border-white/10 rounded-2xl p-3.5 space-y-3 shadow-xs"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-white/10">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                          {displayTitle}
                        </p>
                        <p className="text-[10px] font-mono text-slate-400 dark:text-zinc-500 truncate mt-0.5">
                          {group.sourceUrl}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-zinc-400 mt-1">
                          Tags: <span className="font-semibold">{buildTagsWithSection(group.targetSection, group.extraTags)}</span>
                          {group.customModel ? ` • Model: ${group.customModel}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        <div className="inline-flex bg-slate-100 dark:bg-[#161D2C] p-0.5 rounded-lg border border-slate-200 dark:border-white/10">
                          <button
                            type="button"
                            disabled={group.published}
                            onClick={() => handleUpdateGroupSection(group.groupId, 'gay')}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold transition cursor-pointer disabled:cursor-default ${
                              group.targetSection === 'gay'
                                ? 'bg-[#EE6C4D] text-white'
                                : 'text-slate-500 dark:text-zinc-400'
                            }`}
                          >
                            gay
                          </button>
                          <button
                            type="button"
                            disabled={group.published}
                            onClick={() => handleUpdateGroupSection(group.groupId, 'straight')}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold transition cursor-pointer disabled:cursor-default ${
                              group.targetSection === 'straight'
                                ? 'bg-sky-500 text-white'
                                : 'text-slate-500 dark:text-zinc-400'
                            }`}
                          >
                            straight
                          </button>
                        </div>

                        {!hasVidaraSuccess && byseJob?.embedUrl && (
                          <button
                            type="button"
                            onClick={() => handleCloneToVidara(group)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-200 dark:border-amber-500/30 text-[11px] font-bold text-amber-800 dark:text-amber-300 transition cursor-pointer"
                            title="Clone to Vidara for clean Server 1 & thumbnail"
                          >
                            <Zap className="w-3 h-3" />
                            Clone to Vidara
                          </button>
                        )}

                        {hasAnySuccess && (
                          <>
                            <button
                              type="button"
                              disabled={group.published || group.publishing || stillResolvingTransfers}
                              onClick={() => handlePublishGroup(group)}
                              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-50 ${
                                group.published
                                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30'
                                  : 'bg-[#182238] dark:bg-[#EE6C4D] text-white hover:opacity-90'
                              }`}
                            >
                              {group.publishing ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : group.published ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Plus className="w-3 h-3" />
                              )}
                              {group.published
                                ? 'Published (1 Entry)'
                                : stillResolvingTransfers
                                ? 'Resolving Links...'
                                : 'Publish Combined'}
                            </button>

                            {!group.published && stillResolvingTransfers && (
                              <button
                                type="button"
                                disabled={group.publishing}
                                onClick={() => handlePublishGroup(group)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-[11px] font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
                                title="Publish ready hosts now without waiting for pending transfer"
                              >
                                Publish Ready
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {groupJobs.map((job) => (
                        <div
                          key={job.jobId}
                          className="bg-slate-50 dark:bg-[#0D1119] border border-slate-200/80 dark:border-white/10 rounded-xl p-2.5 flex flex-col gap-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-white dark:bg-[#161D2C] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-200">
                                  {job.hostType === 'vidara' ? 'Server 1 • ' : job.hostType === 'byse' ? 'Server 2 • ' : ''}
                                  {job.hostLabel}
                                </span>
                                {job.status === 'injecting' && (
                                  <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1">
                                    <Loader2 className="w-3 h-3 animate-spin" /> Uploading...
                                  </span>
                                )}
                                {job.status === 'processing' && (
                                  <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                                    <Loader2 className="w-3 h-3 animate-spin" />{' '}
                                    {isTransferCode(job.filecode)
                                      ? `Transferring (${job.hostStatusText || 'queued'})...`
                                      : `${job.hostStatusText || 'Processing'} (${job.progress || 0}%)`}
                                  </span>
                                )}
                                {job.status === 'ready' && (
                                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Ready!
                                  </span>
                                )}
                                {job.status === 'error' && (
                                  <span className="text-[11px] font-bold text-red-600 dark:text-red-400 inline-flex items-center gap-1">
                                    <AlertCircle className="w-3.5 h-3.5" /> {job.error}
                                  </span>
                                )}
                              </div>

                              {job.embedUrl && (
                                <p className="text-[10px] font-mono text-slate-500 dark:text-zinc-400 truncate mt-1">
                                  {job.embedUrl}
                                </p>
                              )}
                              {job.debugText && (
                                <p className="text-[10px] font-mono text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50 rounded p-1.5 mt-1 break-all">
                                  {job.debugText}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {job.status === 'processing' && job.filecode && (
                                <button
                                  type="button"
                                  onClick={() => pollSingleJob(job)}
                                  className="p-1.5 rounded-lg bg-white dark:bg-[#161D2C] hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-200 cursor-pointer"
                                  title="Force Check Status Now"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                </button>
                              )}

                              {job.embedUrl && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(job.embedUrl || '')
                                      setCopiedKey(job.jobId)
                                      setTimeout(() => setCopiedKey(null), 1500)
                                    }}
                                    className="p-1.5 rounded-lg bg-white dark:bg-[#161D2C] hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-200 cursor-pointer"
                                    title="Copy Embed URL"
                                  >
                                    {copiedKey === job.jobId ? (
                                      <Check className="w-3 h-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                  <a
                                    href={job.embedUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-1.5 rounded-lg bg-white dark:bg-[#161D2C] hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-200"
                                    title="Open Embed"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </>
                              )}
                            </div>
                          </div>

                          {job.status === 'processing' && (
                            <div className="w-full h-1 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#EE6C4D] transition-all duration-500"
                                style={{ width: `${Math.min(100, Math.max(8, job.progress || 8))}%` }}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </main>

      {folderModalApi && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateFolderSubmit}
            className="bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Create New Folder</h3>
                <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                  Target: {folderModalApi.label} ({folderModalApi.host_type})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFolderModalApi(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {folderError && (
              <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-medium">
                {folderError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">
                Folder Name
              </label>
              <input
                type="text"
                required
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="e.g. Asian Pack 2026"
                className="w-full bg-slate-50 dark:bg-[#161D2C] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 outline-none focus:border-[#182238]"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setFolderModalApi(null)}
                disabled={creatingFolder}
                className="flex-1 py-2 rounded-xl bg-slate-100 dark:bg-[#161D2C] text-slate-700 dark:text-zinc-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingFolder || !newFolderName.trim()}
                className="flex-1 py-2 rounded-xl bg-[#EE6C4D] hover:opacity-90 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {creatingFolder ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FolderPlus className="w-3.5 h-3.5" />
                )}
                Create Folder
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}