'use client'

import { useState, useEffect } from 'react'
import TopBar from '@/app/components/TopBar'
import Sidebar from '@/app/components/Sidebar'
import {
  Zap,
  Folder,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  Plus,
  ExternalLink,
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
  status: 'injecting' | 'processing' | 'ready' | 'error'
  filecode?: string
  embedUrl?: string
  title?: string
  thumbnail?: string
  progress?: number
  hostStatusText?: string
  error?: string
  published?: boolean
}

export default function RemoteInjectPage() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [hostApis, setHostApis] = useState<HostApiItem[]>([])
  const [selectedApiIds, setSelectedApiIds] = useState<number[]>([])
  const [foldersByApi, setFoldersByApi] = useState<Record<number, HostFolder[]>>({})
  const [selectedFolderByApi, setSelectedFolderByApi] = useState<Record<number, string>>({})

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

  const loadFolders = async (apiId: number) => {
    try {
      const res = await fetch(`/api/host-proxy?apiId=${apiId}&fldId=0`)
      if (res.ok) {
        const data = await res.json()
        setFoldersByApi((prev) => ({ ...prev, [apiId]: data.folders || [] }))
      }
    } catch {
      // silent
    }
  }

  const toggleHostSelect = (id: number) => {
    setSelectedApiIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  // Live Status Polling every 4s for processing jobs
  useEffect(() => {
    const activeJobs = jobs.filter(
      (j) => j.status === 'processing' && j.filecode
    )
    if (activeJobs.length === 0) return

    const timer = setInterval(async () => {
      for (const job of activeJobs) {
        try {
          const res = await fetch(
            `/api/remote-inject?apiId=${job.apiId}&filecode=${encodeURIComponent(job.filecode || '')}`
          )
          if (res.ok) {
            const data = await res.json()
            setJobs((prev) =>
              prev.map((item) =>
                item.jobId === job.jobId
                  ? {
                      ...item,
                      progress: data.progress ?? item.progress,
                      hostStatusText: data.status || item.hostStatusText,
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
        const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

        setJobs((prev) => [
          {
            jobId,
            apiId,
            hostLabel: apiObj?.label || 'Host',
            hostType: apiObj?.host_type || '',
            sourceUrl: link,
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
              fldId: selectedFolderByApi[apiId] || '0',
              customTitle: links.length === 1 ? customTitle : '',
            }),
          })

          const data = await res.json()
          if (!res.ok) throw new Error(data.error || 'Injection failed')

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
            {/* Target Hosts Multi-Picker + Folder Selector */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Select Target Hosts (Check Byse, Vidara, or both)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {hostApis.map((api) => {
                  const isChecked = selectedApiIds.includes(api.id)
                  const folders = foldersByApi[api.id] || []

                  return (
                    <div
                      key={api.id}
                      className={`p-3 rounded-xl border transition ${
                        isChecked
                          ? 'bg-white border-[#182238] shadow-sm'
                          : 'bg-slate-100/60 border-slate-200 opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-900">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleHostSelect(api.id)}
                            className="accent-[#EE6C4D] w-4 h-4 rounded"
                          />
                          <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600">
                            {api.host_type}
                          </span>
                          <span>{api.label}</span>
                        </label>

                        <button
                          type="button"
                          onClick={() => loadFolders(api.id)}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                          title="Refresh Folders"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {isChecked && (
                        <div className="mt-2 flex items-center gap-1.5">
                          <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <select
                            value={selectedFolderByApi[api.id] || '0'}
                            onChange={(e) =>
                              setSelectedFolderByApi((prev) => ({
                                ...prev,
                                [api.id]: e.target.value,
                              }))
                            }
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 outline-none"
                          >
                            <option value="0">Root Folder</option>
                            {folders.map((fl) => (
                              <option key={fl.fld_id} value={fl.fld_id}>
                                {fl.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Links Textarea */}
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
                className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs font-mono text-slate-900 outline-none focus:border-[#182238]"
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

        {/* Live Injection Queue */}
        {filteredJobs.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Injection Queue ({filteredJobs.length})
            </h2>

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
        )}
      </main>
    </div>
  )
}