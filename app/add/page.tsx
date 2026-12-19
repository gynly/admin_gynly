'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import TopBar from '@/app/components/TopBar'
import Sidebar from '@/app/components/Sidebar'
import {
  Sparkles,
  Folder,
  ArrowLeft,
  Check,
  CheckSquare,
  Square,
  Loader2,
  Download,
  Plus,
  AlertCircle,
  CheckCircle2,
  Link2,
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
  parent_id: string
}

interface HostFile {
  filecode: string
  title: string
  thumbnail: string
  duration: string
  views: number
  embed_url: string
}

interface ModelItem {
  id: number
  name: string
}

function buildTagsWithSection(section: 'gay' | 'straight', rawTags: string): string {
  const parts = rawTags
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

export default function AddImportPage() {
  const router = useRouter()
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [mode, setMode] = useState<'single' | 'bulk'>('single')

  // Shared Data
  const [hostApis, setHostApis] = useState<HostApiItem[]>([])
  const [models, setModels] = useState<ModelItem[]>([])
  const [existingUrls, setExistingUrls] = useState<string[]>([])
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // Single Import Form State
  const [selectedApiForFetch, setSelectedApiForFetch] = useState<string>('')
  const [videoUrlInput, setVideoUrlInput] = useState('')
  const [title, setTitle] = useState('')
  const [thumbnailUrl, setThumbnailUrl] = useState('')
  const [duration, setDuration] = useState('HD')
  const [modelName, setModelName] = useState('')
  const [tags, setTags] = useState('')
  const [section, setSection] = useState<'gay' | 'straight'>('gay')
  const [description, setDescription] = useState('')
  const [fetchingMeta, setFetchingMeta] = useState(false)
  const [savingSingle, setSavingSingle] = useState(false)

  // Bulk Import State
  const [bulkApiId, setBulkApiId] = useState<string>('')
  const [currentFldId, setCurrentFldId] = useState<string>('0')
  const [folderHistory, setFolderHistory] = useState<{ id: string; name: string }[]>([
    { id: '0', name: 'Root' },
  ])
  const [folders, setFolders] = useState<HostFolder[]>([])
  const [files, setFiles] = useState<HostFile[]>([])
  const [loadingHost, setLoadingHost] = useState(false)
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [bulkModel, setBulkModel] = useState('')
  const [bulkTags, setBulkTags] = useState('')
  const [bulkSection, setBulkSection] = useState<'gay' | 'straight'>('gay')
  const [importingBulk, setImportingBulk] = useState(false)

  useEffect(() => {
    const init = async () => {
      try {
        const [apisRes, modelsRes, vidsRes] = await Promise.all([
          fetch('/api/host-apis'),
          fetch('/api/models'),
          fetch('/api/videos'),
        ])
        if (apisRes.ok) {
          const allApis = await apisRes.json()
          if (Array.isArray(allApis)) {
            const videoHosts = allApis.filter(
              (a: HostApiItem) => a.host_type !== 'myvidster' && a.is_active
            )
            setHostApis(videoHosts)
            if (videoHosts.length > 0) {
              setBulkApiId(String(videoHosts[0].id))
            }
          }
        }
        if (modelsRes.ok) {
          const m = await modelsRes.json()
          if (Array.isArray(m)) setModels(m)
        }
        if (vidsRes.ok) {
          const v = await vidsRes.json()
          if (Array.isArray(v)) {
            setExistingUrls(v.map((item: { video_url?: string }) => (item.video_url || '').toLowerCase()))
          }
        }
      } catch (e) {
        console.error('Init Add Page Error:', e)
      }
    }
    init()
  }, [])

  const loadHostDirectory = async (apiId: string, fldId: string) => {
    if (!apiId) return
    setLoadingHost(true)
    setStatusBanner(null)
    setSelectedCodes([])
    try {
      const res = await fetch(`/api/host-proxy?apiId=${apiId}&fldId=${encodeURIComponent(fldId)}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load host files')
      setFolders(data.folders || [])
      setFiles(data.files || [])
    } catch (e) {
      setStatusBanner({
        type: 'err',
        text: e instanceof Error ? e.message : 'Host fetch failed',
      })
    }
    setLoadingHost(false)
  }

  useEffect(() => {
    if (mode === 'bulk' && bulkApiId) {
      loadHostDirectory(bulkApiId, currentFldId)
    }
  }, [mode, bulkApiId, currentFldId])

  const handleAutoFetchSingle = async () => {
    if (!videoUrlInput.trim()) return
    setFetchingMeta(true)
    setStatusBanner(null)
    try {
      const res = await fetch('/api/host-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'fetch_info',
          urlOrCode: videoUrlInput.trim(),
          apiId: selectedApiForFetch || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Auto-fetch failed')

      const info = data.data
      if (info.title) setTitle(info.title)
      if (info.thumbnail) setThumbnailUrl(info.thumbnail)
      if (info.duration) setDuration(info.duration)
      if (info.embed_url) setVideoUrlInput(info.embed_url)

      setStatusBanner({ type: 'ok', text: 'Metadata fetched from host!' })
    } catch (e) {
      setStatusBanner({
        type: 'err',
        text: e instanceof Error ? e.message : 'Auto-fetch failed',
      })
    }
    setFetchingMeta(false)
  }

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !videoUrlInput.trim()) return
    setSavingSingle(true)
    setStatusBanner(null)

    try {
      const finalTags = buildTagsWithSection(section, tags)
      const res = await fetch('/api/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          video_url: videoUrlInput,
          thumbnail_url: thumbnailUrl,
          duration,
          model: modelName,
          tags: finalTags,
          section,
          description,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to publish video')

      setStatusBanner({ type: 'ok', text: 'Video published to GAYNly!' })
      setTitle('')
      setVideoUrlInput('')
      setThumbnailUrl('')
      setDuration('HD')
      setDescription('')
      setTimeout(() => router.push('/'), 900)
    } catch (e) {
      setStatusBanner({
        type: 'err',
        text: e instanceof Error ? e.message : 'Save failed',
      })
    }
    setSavingSingle(false)
  }

  const isAlreadyImported = (file: HostFile) => {
    return existingUrls.some(
      (u) => u.includes(file.filecode.toLowerCase()) || u === file.embed_url.toLowerCase()
    )
  }

  const filteredHostFiles = files.filter(
    (f) => !searchQuery || f.title.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const toggleSelectFile = (code: string) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    )
  }

  const toggleSelectAllFiles = () => {
    const allCodes = filteredHostFiles.map((f) => f.filecode)
    const allSelected = allCodes.length > 0 && allCodes.every((c) => selectedCodes.includes(c))
    setSelectedCodes(allSelected ? [] : allCodes)
  }

  const handleBulkImport = async () => {
    const itemsToImport = files.filter((f) => selectedCodes.includes(f.filecode))
    if (itemsToImport.length === 0) return

    setImportingBulk(true)
    setStatusBanner(null)
    try {
      const finalTags = buildTagsWithSection(bulkSection, bulkTags)
      const payload = itemsToImport.map((f) => ({
        title: f.title,
        video_url: f.embed_url,
        thumbnail_url: f.thumbnail,
        duration: f.duration,
        views: f.views,
        model: bulkModel.trim(),
        tags: finalTags,
        section: bulkSection,
      }))

      const res = await fetch('/api/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Bulk import failed')

      setExistingUrls((prev) => [...prev, ...payload.map((p) => p.video_url.toLowerCase())])
      setSelectedCodes([])
      setStatusBanner({
        type: 'ok',
        text: `Imported ${payload.length} videos directly to Supabase!`,
      })
    } catch (e) {
      setStatusBanner({
        type: 'err',
        text: e instanceof Error ? e.message : 'Bulk import failed',
      })
    }
    setImportingBulk(false)
  }

  const inputStyle = {
    background: 'var(--bg)',
    border: '1px solid var(--line)',
    color: 'var(--ink)',
  }

  return (
    <div className="min-h-screen flex flex-col pb-16">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <div className="hero">
        <div className="eyebrow">// CONTENT IMPORT</div>
        <h1>Add / Import Videos</h1>
        <p>Single add with auto-fetch or bulk import from Vidara, Byse &amp; LuluStream.</p>
        <div className="grid-floor" />
      </div>

      <main className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 flex-1">
        {/* Mode Switcher */}
        <div
          className="grid grid-cols-2 p-1 rounded-xl gap-1 mb-5 max-w-sm"
          style={{ background: 'var(--bg2)', border: '1px solid var(--line)' }}
        >
          <button
            type="button"
            onClick={() => {
              setMode('single')
              setStatusBanner(null)
            }}
            className="py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
            style={
              mode === 'single'
                ? {
                    background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                    color: '#0d0221',
                  }
                : { color: 'var(--sub)' }
            }
          >
            <Plus className="w-3.5 h-3.5" />
            Single Add / Import
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('bulk')
              setStatusBanner(null)
            }}
            className="py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
            style={
              mode === 'bulk'
                ? {
                    background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                    color: '#0d0221',
                  }
                : { color: 'var(--sub)' }
            }
          >
            <Download className="w-3.5 h-3.5" />
            Bulk Host Import
          </button>
        </div>

        {statusBanner && (
          <div
            className="mb-4 p-3 rounded-xl border text-xs font-semibold flex items-center gap-2"
            style={
              statusBanner.type === 'ok'
                ? {
                    background: 'rgba(16, 185, 129, 0.14)',
                    borderColor: 'rgba(16, 185, 129, 0.45)',
                    color: '#6ee7b7',
                  }
                : {
                    background: 'rgba(255, 62, 200, 0.14)',
                    borderColor: 'var(--pink)',
                    color: 'var(--pink)',
                  }
            }
          >
            {statusBanner.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusBanner.text}</span>
          </div>
        )}

        {mode === 'single' ? (
          <form
            onSubmit={handleSaveSingle}
            className="rounded-2xl p-4 sm:p-5 space-y-4 max-w-2xl"
            style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
          >
            {/* URL Input + Auto-Fetch */}
            <div>
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <label className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--ink)' }}>
                  <Link2 className="w-3.5 h-3.5" style={{ color: 'var(--cyan)' }} />
                  Embed / Video URL or Host Filecode
                </label>
                {hostApis.length > 0 && (
                  <select
                    value={selectedApiForFetch}
                    onChange={(e) => setSelectedApiForFetch(e.target.value)}
                    className="text-[11px] rounded-lg px-2 py-1 outline-none"
                    style={inputStyle}
                  >
                    <option value="">Auto-detect host API</option>
                    {hostApis.map((api) => (
                      <option key={api.id} value={api.id}>
                        {api.label} ({api.host_type})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={videoUrlInput}
                  onChange={(e) => setVideoUrlInput(e.target.value)}
                  placeholder="https://vidara.so/e/... or https://byse.sx/e/..."
                  className="flex-1 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={handleAutoFetchSingle}
                  disabled={fetchingMeta || !videoUrlInput.trim()}
                  className="px-3.5 py-2 rounded-xl hover:brightness-110 disabled:opacity-50 font-orbitron text-[10.5px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                  style={{
                    background: 'rgba(61, 243, 255, 0.16)',
                    border: '1px solid var(--cyan)',
                    color: 'var(--cyan)',
                  }}
                >
                  {fetchingMeta ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  Fetch
                </button>
              </div>
              <p className="text-[10px] mt-1" style={{ color: 'var(--sub)' }}>
                Tip: Separate multiple server URLs with a comma (Server 1, Server 2).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                  Title
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter video title..."
                  className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                  Duration
                </label>
                <input
                  type="text"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  placeholder="12:45"
                  className="w-full rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Thumbnail URL
              </label>
              <input
                type="text"
                value={thumbnailUrl}
                onChange={(e) => setThumbnailUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
              {thumbnailUrl && (
                <img
                  src={thumbnailUrl}
                  alt="Preview"
                  className="mt-2 w-40 aspect-video object-cover rounded-lg"
                  style={{ border: '1px solid var(--line)' }}
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                  Model / Creator
                </label>
                <input
                  type="text"
                  list="models-datalist"
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                />
                <datalist id="models-datalist">
                  {models.map((m) => (
                    <option key={m.id} value={m.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                  Extra Tags
                </label>
                <input
                  type="text"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="asian, hd, twink"
                  className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                  Collection (Auto-Tag)
                </label>
                <select
                  value={section}
                  onChange={(e) => setSection(e.target.value as 'gay' | 'straight')}
                  className="w-full rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                >
                  <option value="gay">Gay (gay)</option>
                  <option value="straight">Straight (straight)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Description
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional video description..."
                className="w-full rounded-xl p-3 text-xs outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
            </div>

            <button
              type="submit"
              disabled={savingSingle}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl hover:brightness-110 disabled:opacity-50 font-orbitron text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              style={{
                background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                color: '#0d0221',
              }}
            >
              {savingSingle ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Publish Video
            </button>
          </form>
        ) : (
          /* BULK IMPORT VIEW */
          <div className="space-y-4">
            {hostApis.length === 0 ? (
              <div
                className="p-6 rounded-2xl text-center text-xs"
                style={{ border: '1px dashed var(--line)', color: 'var(--sub)' }}
              >
                No active Vidara / Byse / LuluStream APIs found. Add one in <strong>API Credentials</strong> first!
              </div>
            ) : (
              <>
                {/* Host Picker & Batch Defaults */}
                <div
                  className="rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3"
                  style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
                >
                  <div>
                    <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                      Select Host API
                    </label>
                    <select
                      value={bulkApiId}
                      onChange={(e) => {
                        setBulkApiId(e.target.value)
                        setCurrentFldId('0')
                        setFolderHistory([{ id: '0', name: 'Root' }])
                      }}
                      className="w-full rounded-xl px-2.5 py-2 text-xs font-semibold outline-none"
                      style={inputStyle}
                    >
                      {hostApis.map((api) => (
                        <option key={api.id} value={api.id}>
                          {api.label} ({api.host_type})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                      Batch Model (Optional)
                    </label>
                    <input
                      type="text"
                      value={bulkModel}
                      onChange={(e) => setBulkModel(e.target.value)}
                      placeholder="Creator name"
                      className="w-full rounded-xl px-2.5 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                      style={inputStyle}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                      Extra Batch Tags (Optional)
                    </label>
                    <input
                      type="text"
                      value={bulkTags}
                      onChange={(e) => setBulkTags(e.target.value)}
                      placeholder="hd, featured"
                      className="w-full rounded-xl px-2.5 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                      style={inputStyle}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                      Collection (Auto-Tag)
                    </label>
                    <select
                      value={bulkSection}
                      onChange={(e) => setBulkSection(e.target.value as 'gay' | 'straight')}
                      className="w-full rounded-xl px-2.5 py-2 text-xs font-semibold outline-none"
                      style={inputStyle}
                    >
                      <option value="gay">Gay (gay)</option>
                      <option value="straight">Straight (straight)</option>
                    </select>
                  </div>
                </div>

                {/* Breadcrumbs & Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap text-xs">
                    {folderHistory.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const nextHist = folderHistory.slice(0, -1)
                          setFolderHistory(nextHist)
                          setCurrentFldId(nextHist[nextHist.length - 1].id)
                        }}
                        className="p-1.5 rounded-lg cursor-pointer hover:border-[var(--cyan)]"
                        style={{
                          background: 'var(--card)',
                          border: '1px solid var(--line)',
                          color: 'var(--ink)',
                        }}
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {folderHistory.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setFolderHistory(folderHistory.slice(0, idx + 1))
                          setCurrentFldId(item.id)
                        }}
                        className="px-2.5 py-1 rounded-lg font-semibold cursor-pointer"
                        style={
                          idx === folderHistory.length - 1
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
                        {item.name}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleSelectAllFiles}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer hover:border-[var(--cyan)]"
                      style={{
                        background: 'var(--card)',
                        border: '1px solid var(--line)',
                        color: 'var(--ink)',
                      }}
                    >
                      {filteredHostFiles.length > 0 &&
                      filteredHostFiles.every((f) => selectedCodes.includes(f.filecode)) ? (
                        <CheckSquare className="w-3.5 h-3.5" style={{ color: 'var(--pink)' }} />
                      ) : (
                        <Square className="w-3.5 h-3.5" style={{ color: 'var(--sub)' }} />
                      )}
                      Select All
                    </button>

                    <button
                      type="button"
                      disabled={selectedCodes.length === 0 || importingBulk}
                      onClick={handleBulkImport}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg hover:brightness-110 disabled:opacity-40 font-orbitron text-[11px] font-bold cursor-pointer"
                      style={{
                        background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                        color: '#0d0221',
                      }}
                    >
                      {importingBulk ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      Import ({selectedCodes.length})
                    </button>
                  </div>
                </div>

                {/* Folders */}
                {folders.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {folders.map((fl) => (
                      <button
                        key={fl.fld_id}
                        type="button"
                        onClick={() => {
                          setFolderHistory((prev) => [...prev, { id: fl.fld_id, name: fl.name }])
                          setCurrentFldId(fl.fld_id)
                        }}
                        className="flex items-center gap-2 p-2.5 rounded-xl text-left transition cursor-pointer hover:border-[var(--cyan)]"
                        style={{
                          background: 'var(--card)',
                          border: '1px solid var(--line)',
                        }}
                      >
                        <Folder className="w-4 h-4 shrink-0" style={{ color: 'var(--cyan)' }} />
                        <span className="text-xs font-semibold truncate" style={{ color: 'var(--ink)' }}>
                          {fl.name}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Host Files Grid */}
                {loadingHost ? (
                  <div className="video-grid-4">
                    {[...Array(8)].map((_, i) => (
                      <div key={i} className="video-card animate-pulse">
                        <div className="video-thumb" />
                        <div className="video-meta">
                          <div className="h-3 rounded w-3/4 mb-1.5" style={{ background: 'var(--line)' }} />
                          <div className="h-2.5 rounded w-1/2" style={{ background: 'var(--line)' }} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredHostFiles.length === 0 ? (
                  <div
                    className="text-center py-12 text-xs rounded-2xl"
                    style={{ border: '1px dashed var(--line)', color: 'var(--sub)' }}
                  >
                    No videos in this folder.
                  </div>
                ) : (
                  <div className="video-grid-4">
                    {filteredHostFiles.map((file) => {
                      const selected = selectedCodes.includes(file.filecode)
                      const imported = isAlreadyImported(file)

                      return (
                        <div
                          key={file.filecode}
                          onClick={() => toggleSelectFile(file.filecode)}
                          className={`group video-card ${selected ? 'video-card-selected' : ''}`}
                        >
                          <div className="video-thumb">
                            {file.thumbnail ? (
                              <img
                                src={file.thumbnail}
                                alt={file.title}
                                className="video-thumb-img"
                                loading="lazy"
                              />
                            ) : (
                              <div className="w-full h-full" style={{ background: 'var(--bg2)' }} />
                            )}

                            <div
                              className={`video-check ${
                                selected ? 'video-check-active' : 'video-check-idle'
                              }`}
                            >
                              <Check className="w-3 h-3 stroke-[3]" />
                            </div>

                            {imported && (
                              <span className="font-orbitron absolute top-1.5 right-1.5 bg-emerald-500 text-[#0d0221] text-[8.5px] font-bold px-1.5 py-[2px] rounded z-[2]">
                                Imported
                              </span>
                            )}

                            <span className="video-duration">{file.duration}</span>
                          </div>

                          <div className="video-meta">
                            <p className="video-title">{file.title}</p>
                            <p className="video-subtext font-mono truncate">{file.filecode}</p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>
    </div>
  )
}