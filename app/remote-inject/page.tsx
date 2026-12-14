'use client'

import { useState, useEffect } from 'react'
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
} from 'lucide-react'

interface HostApiItem {
  id: number
  label: string
  host_type: string
  is_active: boolean
}

interface HostFolder {
  fld_id: string
  name: string
}

interface InjectJob {
  jobId: string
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
  progress?: number
  hostStatusText?: string
  renamed?: boolean
  error?: string
  debugText?: string
  published?: boolean
}

export default function RemoteInjectPage() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [hostApis, setHostApis] = useState<HostApiItem[]>([])
  const [selectedApiIds, setSelectedApiIds] = useState<number[]>([])
  const [foldersByApi, setFoldersByApi] = useState<Record<number, HostFolder[]>>({})
  const [loadingFoldersByApi, setLoadingFoldersByApi] = useState<Record<number, boolean>>({})
  const [selectedFolderByApi, setSelectedFolderByApi] = useState<Record<number, string>>({})
  const [openDropdownApiId, setOpenDropdownApiId] = useState<number | null>(null)

  const [folderModalApi, setFolderModalApi] = useState<HostApiItem | null>(null)
  const [newFolderName, setNewFolderName] = useState('')
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [folderError, setFolderError] = useState<string | null>(null)

  const [urlsInput, setUrlsInput] = useState('')
  const [customTitle, setCustomTitle] = useState('')
  const [isInjecting, setIsInjecting] = useState(false)
  const [jobs, setJobs] = useState<InjectJob[]>([])
  const [copiedJobId, setCopiedJobId] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/host-apis')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) {
          const validHosts = data.filter(
            (a: HostApiItem) => a.host_type !== 'myvidster' && a.is_active
          )
          setHostApis(validHosts)
          if (validHosts.length > 0) {
            setSelectedApiIds(validHosts.map((h: HostApiItem) => h.id))
            validHosts.forEach((h: HostApiItem) => loadFolders(h.id))
          }
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('[data-folder-dropdown]')) {
        setOpenDropdownApiId(null)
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
        setFoldersByApi((prev) => ({ ...prev, [apiId]: data.folders || [] }))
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

  // Live Status Polling + Post-Upload Rename Enforcement
  useEffect(() => {
    const activeJobs = jobs.filter(
      (j) => (j.status === 'processing' || (j.status === 'ready' && !j.renamed)) && j.filecode
    )
    if (activeJobs.length === 0) return

    const timer = setInterval(async () => {
      for (const job of activeJobs) {
        try {
          const params = new URLSearchParams({
            apiId: String(job.apiId),
            filecode: job.filecode || '',
            title: job.title || '',
            fldId: job.fldId || '0',
            needsRename: job.renamed ? '0' : '1',
          })
          const res = await fetch(`/api/remote-inject?${params.toString()}`)
          if (res.ok) {
            const data = await res.json()
            setJobs((prev) =>
              prev.map((item) =>
                item.jobId === job.jobId
                  ? {
                      ...item,
                      progress: data.progress ?? item.progress,
                      hostStatusText: data.status || item.hostStatusText,
                      renamed: item.renamed || Boolean(data.renamed),
                      status: data.ready ? 'ready' : 'processing',
                    }
                  : item
              )
            )
          }
        } catch {
          // keep polling
        }
      }
    }, 4000)

    return () => clearInterval(timer)
  }, [jobs])

  const handleStartInject = async (e: React.FormEvent) => {
    e.preventDefault()
    const links = urlsInput
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)

    if (links.length === 0 || selectedApiIds.length === 0) return

    setIsInjecting(true)

    for (const link of links) {
      for (const apiId of selectedApiIds) {
        const apiObj = hostApis.find((a) => a.id === apiId)
        const fldId = selectedFolderByApi[apiId] || '0'
        const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

        setJobs((prev) => [
          {
            jobId,
            apiId,
            hostLabel: apiObj?.label || 'Host',
            hostType: apiObj?.host_type || '',
            sourceUrl: link,
            fldId,
            title: links.length === 1 && customTitle ? customTitle : undefined,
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
              customTitle: links.length === 1 ? customTitle : '',
            }),
          })

          const data = await res.json()
          if (!res.ok) {
            const debugStr = data.debug ? JSON.stringify(data.debug) : undefined
            setJobs((prev) =>
              prev.map((item) =>
                item.jobId === jobId
                  ? {
                      ...item,
                      status: 'error',
                      error: data.error || 'Injection failed',
                      debugText: debugStr,
                    }
                  : item
              )
            )
            continue
          }

          setJobs((prev) =>
            prev.map((item) =>
              item.jobId === jobId
                ? {
                    ...item,
                    status: 'processing',
                    filecode: data.filecode,
                    embedUrl: data.embedUrl,
                    title: data.title,
                    thumbnail: data.thumbnail,
                    progress: 0,
                    hostStatusText: 'queued',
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
    }

    setIsInjecting(false)
    setUrlsInput('')
    setCustomTitle('')
  }

  const handlePublishToSite = async (job: InjectJob) => {
    if (!job.embedUrl) return
    try {
      const res = await fetch('/api/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: job.title || 'Remote Uploaded Video',
          video_url: job.embedUrl,
          thumbnail_url: job.thumbnail || '',
          duration: 'HD',
          section: 'gay',
        }),
      })
      if (res.ok) {
        setJobs((prev) =>
          prev.map((j) => (j.jobId === job.jobId ? { ...j, published: true } : j))
        )
      }
    } catch {
      // silent
    }
  }

  const filteredJobs = jobs.filter(
    (j) =>
      !searchQuery ||
      j.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      j.sourceUrl.toLowerCase().includes(searchQuery.toLowerCase()) ||
      j.hostLabel.toLowerCase().includes(searchQuery.toLowerCase())
  )

  return (
    <div className="min-h-screen flex flex-col bg-white pb-16">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <main className="max-w-4xl w-full mx-auto px-3 sm:px-6 py-5 flex-1">
        <div className="mb-4">
          <h1 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            <Zap className="w-5 h-5 text-[#EE6C4D]" />
            Remote Inject to Byse & Vidara
          </h1>
          <p className="text-xs text-slate-500">
            Supports X.com, Reddit, Bluesky, RedGIFs, Streamable, direct MP4/M3U8 & webpages
          </p>
        </div>

        {hostApis.length === 0 ? (
          <div className="p-6 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
            No active Vidara / Byse / LuluStream APIs found. Add them in <strong>API Credentials</strong> first!
          </div>
        ) : (
          <form
            onSubmit={handleStartInject}
            className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 sm:p-5 space-y-4 mb-6"
          >
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Select Target Hosts & Destination Folder
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {hostApis.map((api) => {
                  const isChecked = selectedApiIds.includes(api.id)
                  const folders = foldersByApi[api.id] || []
                  const activeFldId = selectedFolderByApi[api.id] || '0'
                  const activeFolderObj = folders.find((f) => f.fld_id === activeFldId)
                  const activeFolderName =
                    activeFldId === '0' ? 'Root Folder' : activeFolderObj?.name || 'Root Folder'
                  const isFoldersLoading = loadingFoldersByApi[api.id]
                  const isDropdownOpen = openDropdownApiId === api.id

                  return (
                    <div
                      key={api.id}
                      data-folder-dropdown
                      className={`p-3 rounded-xl border transition relative ${
                        isChecked
                          ? 'bg-white border-[#182238] shadow-sm'
                          : 'bg-slate-100/60 border-slate-200 opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-900 min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleHostSelect(api.id)}
                            className="accent-[#EE6C4D] w-4 h-4 rounded shrink-0"
                          />
                          <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 shrink-0">
                            {api.host_type}
                          </span>
                          <span className="truncate">{api.label}</span>
                        </label>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setFolderError(null)
                              setNewFolderName('')
                              setFolderModalApi(api)
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-slate-700 transition cursor-pointer"
                            title="Create New Folder"
                          >
                            <FolderPlus className="w-3 h-3 text-[#EE6C4D]" />
                            New
                          </button>

                          <button
                            type="button"
                            onClick={() => loadFolders(api.id)}
                            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                            title="Refresh Folders"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isFoldersLoading ? 'animate-spin' : ''}`} />
                          </button>
                        </div>
                      </div>

                      {isChecked && (
                        <div className="mt-2.5 relative">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenDropdownApiId(isDropdownOpen ? null : api.id)
                            }
                            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 transition cursor-pointer"
                          >
                            <span className="flex items-center gap-2 truncate">
                              <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              <span className="truncate">{activeFolderName}</span>
                            </span>
                            <ChevronDown
                              className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                                isDropdownOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {isDropdownOpen && (
                            <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 max-h-48 overflow-y-auto modern-scroll space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedFolderByApi((prev) => ({ ...prev, [api.id]: '0' }))
                                  setOpenDropdownApiId(null)
                                }}
                                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                  activeFldId === '0'
                                    ? 'bg-[#182238] text-white'
                                    : 'text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  {activeFldId === '0' ? (
                                    <FolderOpen className="w-3.5 h-3.5 text-[#EE6C4D] shrink-0" />
                                  ) : (
                                    <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                  )}
                                  Root Folder
                                </span>
                                {activeFldId === '0' && (
                                  <Check className="w-3.5 h-3.5 text-[#EE6C4D] shrink-0" />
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
                                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                      isActive
                                        ? 'bg-[#182238] text-white'
                                        : 'text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 truncate">
                                      {isActive ? (
                                        <FolderOpen className="w-3.5 h-3.5 text-[#EE6C4D] shrink-0" />
                                      ) : (
                                        <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                      )}
                                      <span className="truncate">{fl.name}</span>
                                    </span>
                                    {isActive && (
                                      <Check className="w-3.5 h-3.5 text-[#EE6C4D] shrink-0" />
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

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Video / Post URLs (One per line)
              </label>
              <textarea
                rows={4}
                required
                value={urlsInput}
                onChange={(e) => setUrlsInput(e.target.value)}
                placeholder={'https://x.com/user/status/123456\nhttps://www.redgifs.com/watch/...\nhttps://example.com/video.mp4'}
                className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs font-mono text-slate-900 outline-none focus:border-[#182238] modern-scroll"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Custom Title (Optional — for single URL)
              </label>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Leave blank to auto-extract title..."
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#182238]"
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
              Start Remote Inject
            </button>
          </form>
        )}

        {filteredJobs.length > 0 && (
          <div className="space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Injection Queue ({filteredJobs.length})
            </h2>

            <div className="max-h-[420px] overflow-y-auto modern-scroll space-y-2.5 pr-1">
              {filteredJobs.map((job) => (
                <div
                  key={job.jobId}
                  className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                          {job.hostLabel}
                        </span>
                        {job.status === 'injecting' && (
                          <span className="text-[11px] font-semibold text-blue-600 inline-flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" /> Extracting & Sending...
                          </span>
                        )}
                        {job.status === 'processing' && (
                          <span className="text-[11px] font-semibold text-amber-600 inline-flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" /> {job.hostStatusText || 'Processing'} ({job.progress || 0}%)
                          </span>
                        )}
                        {job.status === 'ready' && (
                          <span className="text-[11px] font-bold text-emerald-600 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Ready!
                          </span>
                        )}
                        {job.status === 'error' && (
                          <span className="text-[11px] font-bold text-red-600 inline-flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5" /> {job.error}
                          </span>
                        )}
                      </div>

                      <p className="text-xs font-bold text-slate-900 truncate mt-1">
                        {job.title || job.sourceUrl}
                      </p>
                      <p className="text-[10px] font-mono text-slate-400 truncate">
                        {job.embedUrl || job.sourceUrl}
                      </p>
                      {job.debugText && (
                        <p className="text-[10px] font-mono text-red-500 bg-red-50 border border-red-100 rounded p-1.5 mt-1 break-all">
                          {job.debugText}
                        </p>
                      )}
                    </div>

                    {job.embedUrl && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(job.embedUrl || '')
                            setCopiedJobId(job.jobId)
                            setTimeout(() => setCopiedJobId(null), 1500)
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                          title="Copy Embed URL"
                        >
                          {copiedJobId === job.jobId ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <a
                          href={job.embedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                          title="Open Embed"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>

                        <button
                          type="button"
                          disabled={job.published}
                          onClick={() => handlePublishToSite(job)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            job.published
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-[#182238] text-white hover:opacity-90'
                          }`}
                        >
                          {job.published ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                          {job.published ? 'Published' : 'Publish'}
                        </button>
                      </div>
                    )}
                  </div>

                  {job.status === 'processing' && (
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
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
        )}
      </main>

      {folderModalApi && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateFolderSubmit}
            className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Create New Folder</h3>
                <p className="text-[11px] text-slate-400">
                  Target: {folderModalApi.label} ({folderModalApi.host_type})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFolderModalApi(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {folderError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                {folderError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Folder Name
              </label>
              <input
                type="text"
                required
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="e.g. Asian Pack 2026"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#182238]"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setFolderModalApi(null)}
                disabled={creatingFolder}
                className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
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