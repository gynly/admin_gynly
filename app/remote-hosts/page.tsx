'use client'

import { useState, useEffect } from 'react'
import TopBar from '@/app/components/TopBar'
import Sidebar from '@/app/components/Sidebar'
import {
  Folder,
  FolderOpen,
  FolderPlus,
  Edit3,
  Trash2,
  FolderInput,
  ArrowLeft,
  RefreshCw,
  ExternalLink,
  Copy,
  Check,
  CheckSquare,
  Square,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  SearchX,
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

export default function RemoteHostsPage() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [hostApis, setHostApis] = useState<HostApiItem[]>([])
  const [selectedApiId, setSelectedApiId] = useState<string>('')
  const [currentFldId, setCurrentFldId] = useState<string>('0')
  const [page, setPage] = useState<number>(1)

  const [treeFolders, setTreeFolders] = useState<HostFolder[]>([])
  const [expandedFolderIds, setExpandedFolderIds] = useState<string[]>(['0'])
  const [showFolderTree, setShowFolderTree] = useState(true)
  const [files, setFiles] = useState<HostFile[]>([])
  const [loading, setLoading] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // Multi-select
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [copiedCode, setCopiedCode] = useState<string | null>(null)

  // File Modals
  const [editTarget, setEditTarget] = useState<HostFile | null>(null)
  const [editTitleInput, setEditTitleInput] = useState('')
  const [moveModalOpen, setMoveModalOpen] = useState(false)
  const [moveTargets, setMoveTargets] = useState<string[]>([])
  const [targetMoveFldId, setTargetMoveFldId] = useState('0')

  // Folder Modals
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [editFolderTarget, setEditFolderTarget] = useState<HostFolder | null>(null)
  const [editFolderName, setEditFolderName] = useState('')

  const [busy, setBusy] = useState(false)

  useEffect(() => {
    fetch('/api/host-apis')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) {
          const valid = data.filter(
            (a: HostApiItem) => a.host_type !== 'myvidster' && a.is_active
          )
          setHostApis(valid)
          if (valid.length > 0) setSelectedApiId(String(valid[0].id))
        }
      })
      .catch(() => {})
  }, [])

  const loadDirectory = async (apiId: string, fldId: string, pg: number) => {
    if (!apiId) return
    setLoading(true)
    setSelectedCodes([])
    try {
      const res = await fetch(
        `/api/host-proxy?apiId=${apiId}&fldId=${encodeURIComponent(fldId)}&page=${pg}`
      )
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load host storage')

      setFiles(data.files || [])

      const incomingFolders: HostFolder[] = data.allFolders || data.folders || []
      setTreeFolders((prev) => {
        if (fldId === '0') {
          return incomingFolders
        }
        const map = new Map<string, HostFolder>()
        for (const f of prev) map.set(f.fld_id, f)
        for (const f of incomingFolders) map.set(f.fld_id, f)
        return Array.from(map.values())
      })
    } catch (e) {
      setStatusMsg({
        type: 'err',
        text: e instanceof Error ? e.message : 'Failed to load directory',
      })
    }
    setLoading(false)
  }

  useEffect(() => {
    if (selectedApiId) {
      loadDirectory(selectedApiId, currentFldId, page)
    }
  }, [selectedApiId, currentFldId, page])

  const filteredFiles = files.filter(
    (f) =>
      !searchQuery ||
      f.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      f.filecode.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const selectFolder = (fldId: string) => {
    setCurrentFldId(fldId)
    setPage(1)
    if (fldId !== '0' && !expandedFolderIds.includes(fldId)) {
      setExpandedFolderIds((prev) => [...prev, fldId])
    }
  }

  const toggleExpandFolder = (fldId: string) => {
    setExpandedFolderIds((prev) =>
      prev.includes(fldId) ? prev.filter((id) => id !== fldId) : [...prev, fldId]
    )
  }

  const toggleSelect = (code: string) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    )
  }

  const toggleSelectAll = () => {
    const all = filteredFiles.map((f) => f.filecode)
    const allSelected = all.length > 0 && all.every((c) => selectedCodes.includes(c))
    setSelectedCodes(allSelected ? [] : all)
  }

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editTarget || !editTitleInput.trim()) return
    setBusy(true)
    setStatusMsg(null)

    try {
      const res = await fetch('/api/host-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rename_file',
          apiId: selectedApiId,
          filecode: editTarget.filecode,
          title: editTitleInput.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Rename failed')

      setFiles((prev) =>
        prev.map((f) =>
          f.filecode === editTarget.filecode ? { ...f, title: editTitleInput.trim() } : f
        )
      )
      setEditTarget(null)
      setStatusMsg({ type: 'ok', text: 'Video title updated on remote host!' })
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Rename failed',
      })
    }
    setBusy(false)
  }

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newFolderName.trim()) return
    setBusy(true)
    setStatusMsg(null)

    try {
      const res = await fetch('/api/host-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_folder',
          apiId: selectedApiId,
          name: newFolderName.trim(),
          parentId: currentFldId,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Folder creation failed')

      setNewFolderName('')
      setNewFolderOpen(false)
      setStatusMsg({ type: 'ok', text: 'Folder created!' })
      loadDirectory(selectedApiId, currentFldId, page)
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Create folder failed',
      })
    }
    setBusy(false)
  }

  const handleRenameFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editFolderTarget || !editFolderName.trim()) return
    setBusy(true)
    setStatusMsg(null)

    try {
      const res = await fetch('/api/host-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rename_folder',
          apiId: selectedApiId,
          fldId: editFolderTarget.fld_id,
          name: editFolderName.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Folder rename failed')

      setTreeFolders((prev) =>
        prev.map((fl) =>
          fl.fld_id === editFolderTarget.fld_id ? { ...fl, name: editFolderName.trim() } : fl
        )
      )
      setEditFolderTarget(null)
      setStatusMsg({ type: 'ok', text: 'Folder renamed!' })
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Folder rename failed',
      })
    }
    setBusy(false)
  }

  const handleDeleteFolder = async (folder: HostFolder) => {
    if (!confirm(`Delete folder "${folder.name}" from the remote host?`)) return
    setBusy(true)
    setStatusMsg(null)

    try {
      const res = await fetch('/api/host-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete_folder',
          apiId: selectedApiId,
          fldId: folder.fld_id,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Folder delete failed')

      setTreeFolders((prev) => prev.filter((fl) => fl.fld_id !== folder.fld_id))
      if (currentFldId === folder.fld_id) {
        setCurrentFldId('0')
        setPage(1)
      }
      setStatusMsg({ type: 'ok', text: `Deleted folder "${folder.name}"!` })
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Folder delete failed',
      })
    }
    setBusy(false)
  }

  const handleMoveSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (moveTargets.length === 0) return
    setBusy(true)
    setStatusMsg(null)

    try {
      for (const code of moveTargets) {
        await fetch('/api/host-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'move_file',
            apiId: selectedApiId,
            filecode: code,
            fldId: targetMoveFldId,
          }),
        })
      }

      setMoveModalOpen(false)
      setSelectedCodes([])
      setStatusMsg({ type: 'ok', text: `Moved ${moveTargets.length} file(s)!` })
      loadDirectory(selectedApiId, currentFldId, page)
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Move failed',
      })
    }
    setBusy(false)
  }

  const handleDeleteFiles = async (codes: string[]) => {
    if (codes.length === 0) return
    if (!confirm(`Permanently delete ${codes.length} file(s) from the remote host?`)) return

    setBusy(true)
    setStatusMsg(null)
    try {
      for (const code of codes) {
        await fetch('/api/host-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'delete_file',
            apiId: selectedApiId,
            filecode: code,
          }),
        })
      }

      setFiles((prev) => prev.filter((f) => !codes.includes(f.filecode)))
      setSelectedCodes((prev) => prev.filter((c) => !codes.includes(c)))
      setStatusMsg({ type: 'ok', text: `Deleted ${codes.length} file(s) from remote host!` })
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Delete failed',
      })
    }
    setBusy(false)
  }

  const activeFolderName =
    currentFldId === '0'
      ? 'Root'
      : treeFolders.find((f) => f.fld_id === currentFldId)?.name || 'Folder'

  const inputStyle = {
    background: 'var(--bg)',
    border: '1px solid var(--line)',
    color: 'var(--ink)',
  }

  const renderTreeNodes = (parentId: string, depth = 0): React.ReactNode => {
    const children = treeFolders
      .filter((fl) => String(fl.parent_id || '0') === String(parentId))
      .sort((a, b) => a.name.localeCompare(b.name))

    if (children.length === 0) return null

    return children.map((fl) => {
      const hasChildren = treeFolders.some(
        (c) => String(c.parent_id || '0') === String(fl.fld_id)
      )
      const isExpanded = expandedFolderIds.includes(fl.fld_id)
      const isSelected = currentFldId === fl.fld_id

      return (
        <div key={fl.fld_id}>
          <div
            style={{
              paddingLeft: `${depth * 14 + 6}px`,
              background: isSelected ? 'rgba(61, 243, 255, 0.14)' : 'transparent',
              color: isSelected ? 'var(--cyan)' : 'var(--ink)',
            }}
            className="group flex items-center justify-between gap-1.5 pr-1.5 py-1 rounded-lg text-[11.5px] transition hover:bg-white/5"
          >
            <div className="flex items-center gap-1 min-w-0 flex-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleExpandFolder(fl.fld_id)}
                  className="p-0.5 cursor-pointer shrink-0 hover:text-[var(--cyan)]"
                  style={{ color: 'var(--sub)' }}
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}

              <button
                type="button"
                onClick={() => selectFolder(fl.fld_id)}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer py-0.5"
              >
                {isSelected ? (
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--pink)' }} />
                ) : (
                  <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--cyan)' }} />
                )}
                <span className={`truncate ${isSelected ? 'font-bold' : ''}`}>{fl.name}</span>
              </button>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setEditFolderTarget(fl)
                  setEditFolderName(fl.name)
                }}
                className="p-1 rounded hover:text-[var(--cyan)] cursor-pointer"
                style={{ color: 'var(--sub)' }}
                title="Rename Folder"
              >
                <Edit3 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteFolder(fl)}
                className="p-1 rounded hover:text-[var(--pink)] cursor-pointer"
                style={{ color: 'var(--sub)' }}
                title="Delete Folder"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {hasChildren && isExpanded && renderTreeNodes(fl.fld_id, depth + 1)}
        </div>
      )
    })
  }

  return (
    <div className="min-h-screen flex flex-col pb-24">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <div className="hero">
        <div className="eyebrow">// HOST STORAGE</div>
        <h1>Remote Hosts Manager</h1>
        <p>Edit, rename, move, or delete folders &amp; files on Vidara, Byse &amp; LuluStream.</p>
        <div className="grid-floor" />
      </div>

      <main className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 flex-1">
        {/* Host Switcher */}
        {hostApis.length > 0 && (
          <div className="flex items-center justify-end gap-2 mb-3">
            <select
              value={selectedApiId}
              onChange={(e) => {
                setSelectedApiId(e.target.value)
                setCurrentFldId('0')
                setTreeFolders([])
                setPage(1)
              }}
              className="rounded-xl px-3 py-1.5 text-xs font-bold outline-none focus:border-[var(--cyan)]"
              style={{
                background: 'var(--card)',
                border: '1px solid var(--line)',
                color: 'var(--ink)',
              }}
            >
              {hostApis.map((api) => (
                <option key={api.id} value={api.id}>
                  {api.label} ({api.host_type})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => loadDirectory(selectedApiId, currentFldId, page)}
              className="p-2 rounded-xl cursor-pointer hover:border-[var(--cyan)]"
              style={{
                background: 'var(--card)',
                border: '1px solid var(--line)',
                color: 'var(--cyan)',
              }}
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}

        {statusMsg && (
          <div
            className="mb-3 p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between"
            style={
              statusMsg.type === 'ok'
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
            <span>{statusMsg.text}</span>
            <button
              type="button"
              onClick={() => setStatusMsg(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {hostApis.length === 0 ? (
          <div
            className="p-8 rounded-2xl text-center text-xs"
            style={{ border: '1px dashed var(--line)', color: 'var(--sub)' }}
          >
            No active Vidara / Byse / LuluStream APIs found. Add them in <strong>API Credentials</strong> first!
          </div>
        ) : (
          <div className="space-y-3">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs">
                {currentFldId !== '0' && (
                  <button
                    type="button"
                    onClick={() => selectFolder('0')}
                    className="p-1.5 rounded-lg cursor-pointer hover:border-[var(--cyan)]"
                    style={{
                      background: 'var(--card)',
                      border: '1px solid var(--line)',
                      color: 'var(--ink)',
                    }}
                    title="Back to Root"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowFolderTree((p) => !p)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer hover:border-[var(--cyan)]"
                  style={{
                    background: 'var(--card)',
                    border: '1px solid var(--line)',
                    color: 'var(--ink)',
                  }}
                >
                  <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--pink)' }} />
                  <span>{activeFolderName}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      showFolderTree ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setNewFolderOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer hover:border-[var(--cyan)]"
                  style={{
                    background: 'var(--card)',
                    border: '1px solid var(--line)',
                    color: 'var(--ink)',
                  }}
                >
                  <FolderPlus className="w-3.5 h-3.5" style={{ color: 'var(--cyan)' }} />
                  New
                </button>

                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer hover:border-[var(--cyan)]"
                  style={{
                    background: 'var(--card)',
                    border: '1px solid var(--line)',
                    color: 'var(--ink)',
                  }}
                >
                  {filteredFiles.length > 0 &&
                  filteredFiles.every((f) => selectedCodes.includes(f.filecode)) ? (
                    <CheckSquare className="w-3.5 h-3.5" style={{ color: 'var(--pink)' }} />
                  ) : (
                    <Square className="w-3.5 h-3.5" style={{ color: 'var(--sub)' }} />
                  )}
                  Select All
                </button>
              </div>
            </div>

            {/* Compact Collapsible Folder Tree */}
            {showFolderTree && (
              <div
                className="rounded-xl p-2 max-h-48 overflow-y-auto modern-scroll space-y-0.5"
                style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
              >
                <button
                  type="button"
                  onClick={() => selectFolder('0')}
                  className="w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11.5px] text-left transition cursor-pointer"
                  style={
                    currentFldId === '0'
                      ? {
                          background: 'rgba(61, 243, 255, 0.14)',
                          color: 'var(--cyan)',
                          fontWeight: 700,
                        }
                      : { color: 'var(--ink)' }
                  }
                >
                  <FolderOpen
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: currentFldId === '0' ? 'var(--pink)' : 'var(--cyan)' }}
                  />
                  <span>Root ({treeFolders.length} folders)</span>
                </button>

                {renderTreeNodes('0', 1)}
              </div>
            )}

            {/* Files Grid */}
            {loading ? (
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
            ) : filteredFiles.length === 0 ? (
              <div
                className="flex flex-col items-center justify-center py-14 rounded-2xl"
                style={{ border: '1px dashed var(--line)', color: 'var(--sub)' }}
              >
                <SearchX className="w-9 h-9 mb-2 opacity-60" style={{ color: 'var(--cyan)' }} />
                <p className="text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                  No files found in &ldquo;{activeFolderName}&rdquo;.
                </p>
              </div>
            ) : (
              <div className="video-grid-4">
                {filteredFiles.map((file) => {
                  const selected = selectedCodes.includes(file.filecode)

                  return (
                    <div
                      key={file.filecode}
                      className={`group video-card ${selected ? 'video-card-selected' : ''}`}
                    >
                      <div
                        onClick={() => toggleSelect(file.filecode)}
                        className="video-thumb cursor-pointer"
                      >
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

                        <span className="video-duration">{file.duration}</span>
                      </div>

                      <div className="p-2.5 flex-1 flex flex-col justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                          <p className="video-title">{file.title}</p>
                          <p className="video-subtext font-mono truncate">
                            {file.filecode} · {file.views.toLocaleString()} views
                          </p>
                        </div>

                        {/* Single-Item Host Controls */}
                        <div
                          className="flex items-center justify-between pt-2 gap-1"
                          style={{ borderTop: '1px solid var(--line)' }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setEditTarget(file)
                              setEditTitleInput(file.title)
                            }}
                            className="p-1.5 rounded-lg cursor-pointer hover:border-[var(--cyan)] hover:text-[var(--cyan)]"
                            style={{
                              background: 'var(--bg)',
                              border: '1px solid var(--line)',
                              color: 'var(--ink)',
                            }}
                            title="Rename / Edit"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMoveTargets([file.filecode])
                              setMoveModalOpen(true)
                            }}
                            className="p-1.5 rounded-lg cursor-pointer hover:border-[var(--cyan)] hover:text-[var(--cyan)]"
                            style={{
                              background: 'var(--bg)',
                              border: '1px solid var(--line)',
                              color: 'var(--ink)',
                            }}
                            title="Move to Folder"
                          >
                            <FolderInput className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(file.embed_url)
                              setCopiedCode(file.filecode)
                              setTimeout(() => setCopiedCode(null), 1500)
                            }}
                            className="p-1.5 rounded-lg cursor-pointer hover:border-[var(--cyan)] hover:text-[var(--cyan)]"
                            style={{
                              background: 'var(--bg)',
                              border: '1px solid var(--line)',
                              color: 'var(--ink)',
                            }}
                            title="Copy Embed URL"
                          >
                            {copiedCode === file.filecode ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <a
                            href={file.embed_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-lg hover:border-[var(--cyan)] hover:text-[var(--cyan)]"
                            style={{
                              background: 'var(--bg)',
                              border: '1px solid var(--line)',
                              color: 'var(--ink)',
                            }}
                            title="Open Embed"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>

                          <button
                            type="button"
                            onClick={() => handleDeleteFiles([file.filecode])}
                            className="p-1.5 rounded-lg cursor-pointer"
                            style={{
                              background: 'rgba(239, 68, 68, 0.16)',
                              border: '1px solid rgba(239, 68, 68, 0.45)',
                              color: '#fca5a5',
                            }}
                            title="Delete from Host"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Pagination */}
            <div className="pagination pt-4">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                Previous
              </button>
              <span className="pg active">Page {page}</span>
              <button
                type="button"
                disabled={files.length < 100 || loading}
                onClick={() => setPage((p) => p + 1)}
              >
                Next Page
                <ChevronRight className="w-3.5 h-3.5 ml-1" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* FLOATING BULK ACTION BAR FOR REMOTE HOST */}
      {selectedCodes.length > 0 && (
        <div className="fixed bottom-4 inset-x-0 z-40 px-3 flex justify-center">
          <div
            className="rounded-2xl shadow-2xl px-4 py-2.5 flex items-center justify-between gap-3 max-w-md w-full backdrop-blur-md"
            style={{
              background: 'rgba(23, 10, 62, 0.94)',
              border: '1px solid var(--line)',
              boxShadow: '0 0 28px rgba(61, 243, 255, 0.2)',
            }}
          >
            <div className="flex items-center gap-2">
              <span
                className="font-orbitron text-xs font-extrabold px-2 py-0.5 rounded-md"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {selectedCodes.length}
              </span>
              <button
                type="button"
                onClick={() => setSelectedCodes([])}
                className="text-[11px] hover:text-[var(--cyan)] underline cursor-pointer"
                style={{ color: 'var(--sub)' }}
              >
                Clear
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMoveTargets(selectedCodes)
                  setMoveModalOpen(true)
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer hover:border-[var(--cyan)]"
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--line)',
                  color: 'var(--cyan)',
                }}
              >
                <FolderInput className="w-3.5 h-3.5" />
                Move
              </button>
              <button
                type="button"
                onClick={() => handleDeleteFiles(selectedCodes)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-bold text-white cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RENAME FILE MODAL */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(6, 1, 18, 0.78)', backdropFilter: 'blur(4px)' }}
        >
          <form
            onSubmit={handleRenameSubmit}
            className="rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
            style={{
              background: 'var(--bg2)',
              border: '1px solid var(--line)',
              boxShadow: '0 0 28px rgba(61, 243, 255, 0.18)',
            }}
          >
            <div
              className="flex items-center justify-between pb-2.5"
              style={{ borderBottom: '1px solid var(--line)' }}
            >
              <h3 className="font-orbitron text-xs font-bold" style={{ color: 'var(--cyan)' }}>
                // Rename Remote Video
              </h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="sidebar-close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                New Title
              </label>
              <input
                type="text"
                required
                value={editTitleInput}
                onChange={(e) => setEditTitleInput(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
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
                disabled={busy}
                className="flex-1 py-2 rounded-xl font-orbitron text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Title
              </button>
            </div>
          </form>
        </div>
      )}

      {/* RENAME FOLDER MODAL */}
      {editFolderTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(6, 1, 18, 0.78)', backdropFilter: 'blur(4px)' }}
        >
          <form
            onSubmit={handleRenameFolderSubmit}
            className="rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
            style={{
              background: 'var(--bg2)',
              border: '1px solid var(--line)',
              boxShadow: '0 0 28px rgba(61, 243, 255, 0.18)',
            }}
          >
            <div
              className="flex items-center justify-between pb-2.5"
              style={{ borderBottom: '1px solid var(--line)' }}
            >
              <h3 className="font-orbitron text-xs font-bold" style={{ color: 'var(--cyan)' }}>
                // Rename Folder
              </h3>
              <button
                type="button"
                onClick={() => setEditFolderTarget(null)}
                className="sidebar-close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Folder Name
              </label>
              <input
                type="text"
                required
                autoFocus
                value={editFolderName}
                onChange={(e) => setEditFolderName(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditFolderTarget(null)}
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
                disabled={busy}
                className="flex-1 py-2 rounded-xl font-orbitron text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* NEW FOLDER MODAL */}
      {newFolderOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(6, 1, 18, 0.78)', backdropFilter: 'blur(4px)' }}
        >
          <form
            onSubmit={handleCreateFolder}
            className="rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
            style={{
              background: 'var(--bg2)',
              border: '1px solid var(--line)',
              boxShadow: '0 0 28px rgba(61, 243, 255, 0.18)',
            }}
          >
            <div
              className="flex items-center justify-between pb-2.5"
              style={{ borderBottom: '1px solid var(--line)' }}
            >
              <div>
                <h3 className="font-orbitron text-xs font-bold" style={{ color: 'var(--cyan)' }}>
                  // Create New Folder
                </h3>
                <p className="text-[11px]" style={{ color: 'var(--sub)' }}>
                  Inside: {activeFolderName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="sidebar-close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Folder Name
              </label>
              <input
                type="text"
                required
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="e.g. Asian Pack 2026"
                className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                style={inputStyle}
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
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
                disabled={busy}
                className="flex-1 py-2 rounded-xl font-orbitron text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MOVE TO FOLDER MODAL */}
      {moveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(6, 1, 18, 0.78)', backdropFilter: 'blur(4px)' }}
        >
          <form
            onSubmit={handleMoveSubmit}
            className="rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
            style={{
              background: 'var(--bg2)',
              border: '1px solid var(--line)',
              boxShadow: '0 0 28px rgba(61, 243, 255, 0.18)',
            }}
          >
            <div
              className="flex items-center justify-between pb-2.5"
              style={{ borderBottom: '1px solid var(--line)' }}
            >
              <h3 className="font-orbitron text-xs font-bold" style={{ color: 'var(--cyan)' }}>
                // Move {moveTargets.length} File(s)
              </h3>
              <button
                type="button"
                onClick={() => setMoveModalOpen(false)}
                className="sidebar-close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--ink)' }}>
                Destination Folder
              </label>
              <select
                value={targetMoveFldId}
                onChange={(e) => setTargetMoveFldId(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-xs font-semibold outline-none"
                style={inputStyle}
              >
                <option value="0">Root Folder</option>
                {treeFolders.map((fl) => (
                  <option key={fl.fld_id} value={fl.fld_id}>
                    {fl.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMoveModalOpen(false)}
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
                disabled={busy}
                className="flex-1 py-2 rounded-xl font-orbitron text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Move Now
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}