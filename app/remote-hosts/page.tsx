'use client'

import { useState, useEffect } from 'react'
import TopBar from '@/app/components/TopBar'
import Sidebar from '@/app/components/Sidebar'
import {
  HardDrive,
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
            style={{ paddingLeft: `${depth * 14 + 6}px` }}
            className={`group flex items-center justify-between gap-1.5 pr-1.5 py-1 rounded-lg text-[11.5px] transition ${
              isSelected
                ? 'bg-[#EE6C4D]/15 text-[#EE6C4D] font-bold'
                : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <div className="flex items-center gap-1 min-w-0 flex-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleExpandFolder(fl.fld_id)}
                  className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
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
                  <FolderOpen className="w-3.5 h-3.5 text-[#EE6C4D] shrink-0" />
                ) : (
                  <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
                <span className="truncate">{fl.name}</span>
              </button>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setEditFolderTarget(fl)
                  setEditFolderName(fl.name)
                }}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                title="Rename Folder"
              >
                <Edit3 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteFolder(fl)}
                className="p-1 rounded hover:bg-red-100 dark:hover:bg-red-500/20 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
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
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#0B0E14] pb-20 transition-colors">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <main className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 flex-1">
        {/* Header & Host Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3">
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-[#EE6C4D]" />
              Remote Hosts Manager
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Edit, rename, move, or delete folders & files on Vidara, Byse & LuluStream
            </p>
          </div>

          {hostApis.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={selectedApiId}
                onChange={(e) => {
                  setSelectedApiId(e.target.value)
                  setCurrentFldId('0')
                  setTreeFolders([])
                  setPage(1)
                }}
                className="bg-slate-50 dark:bg-[#121826] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-zinc-200 outline-none focus:border-[#182238] dark:focus:border-white/30"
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
                className="p-2 rounded-xl bg-slate-100 dark:bg-[#121826] hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-200 cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          )}
        </div>

        {statusMsg && (
          <div
            className={`mb-3 p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${
              statusMsg.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
            }`}
          >
            <span>{statusMsg.text}</span>
            <button
              type="button"
              onClick={() => setStatusMsg(null)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {hostApis.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-white/15 text-center text-xs text-slate-500 dark:text-zinc-400">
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
                    className="p-1.5 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-zinc-300 cursor-pointer"
                    title="Back to Root"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowFolderTree((p) => !p)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-[#161D2C] border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-800 dark:text-zinc-200 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#EE6C4D]" />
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  New
                </button>

                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer"
                >
                  {filteredFiles.length > 0 &&
                  filteredFiles.every((f) => selectedCodes.includes(f.filecode)) ? (
                    <CheckSquare className="w-3.5 h-3.5 text-[#EE6C4D]" />
                  ) : (
                    <Square className="w-3.5 h-3.5" />
                  )}
                  Select All
                </button>
              </div>
            </div>

            {/* Compact Collapsible Folder Tree */}
            {showFolderTree && (
              <div className="bg-slate-50 dark:bg-[#121826] border border-slate-200 dark:border-white/10 rounded-xl p-2 max-h-48 overflow-y-auto modern-scroll space-y-0.5">
                <button
                  type="button"
                  onClick={() => selectFolder('0')}
                  className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11.5px] text-left transition cursor-pointer ${
                    currentFldId === '0'
                      ? 'bg-[#EE6C4D]/15 text-[#EE6C4D] font-bold'
                      : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#EE6C4D] shrink-0" />
                  <span>Root ({treeFolders.length} folders)</span>
                </button>

                {renderTreeNodes('0', 1)}
              </div>
            )}

            {/* Files Grid */}
            {loading ? (
              <div className="video-grid-4">
                {[...Array(8)].map((_, i) => (
                  <div key={i} className="aspect-video rounded-md bg-slate-100 dark:bg-[#161920] animate-pulse" />
                ))}
              </div>
            ) : filteredFiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-slate-400 dark:text-zinc-500 border border-dashed border-slate-200 dark:border-white/15 rounded-2xl">
                <SearchX className="w-9 h-9 mb-2 opacity-60" />
                <p className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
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
                      className={`group flex flex-col rounded-md border transition bg-white dark:bg-[#121826] overflow-hidden ${
                        selected
                          ? 'border-[#EE6C4D] ring-2 ring-[#EE6C4D]/30'
                          : 'border-slate-200 dark:border-white/10'
                      }`}
                    >
                      <div
                        onClick={() => toggleSelect(file.filecode)}
                        className="video-thumb !rounded-none cursor-pointer"
                      >
                        {file.thumbnail ? (
                          <img
                            src={file.thumbnail}
                            alt={file.title}
                            className="video-thumb-img"
                          />
                        ) : (
                          <div className="w-full h-full bg-slate-200 dark:bg-[#161920]" />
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

                      <div className="p-2 flex-1 flex flex-col justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                          <p className="video-title">{file.title}</p>
                          <p className="video-subtext font-mono truncate">
                            {file.filecode} • {file.views.toLocaleString()} views
                          </p>
                        </div>

                        {/* Single-Item Host Controls */}
                        <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-white/10 gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditTarget(file)
                              setEditTitleInput(file.title)
                            }}
                            className="p-1.5 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-zinc-200 cursor-pointer"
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
                            className="p-1.5 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-zinc-200 cursor-pointer"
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
                            className="p-1.5 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-zinc-200 cursor-pointer"
                            title="Copy Embed URL"
                          >
                            {copiedCode === file.filecode ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <a
                            href={file.embed_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-zinc-200"
                            title="Open Embed"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>

                          <button
                            type="button"
                            onClick={() => handleDeleteFiles([file.filecode])}
                            className="p-1.5 rounded-md bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-red-600 dark:text-red-400 cursor-pointer"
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
            <div className="flex justify-center items-center gap-3 pt-4">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-slate-100 dark:bg-[#161920] hover:bg-slate-200 dark:hover:bg-white/10 disabled:opacity-40 text-xs font-semibold text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-white/10 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Previous
              </button>
              <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">Page {page}</span>
              <button
                type="button"
                disabled={files.length < 100 || loading}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-slate-100 dark:bg-[#161920] hover:bg-slate-200 dark:hover:bg-white/10 disabled:opacity-40 text-xs font-semibold text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-white/10 cursor-pointer"
              >
                Next Page
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* FLOATING BULK ACTION BAR FOR REMOTE HOST */}
      {selectedCodes.length > 0 && (
        <div className="fixed bottom-4 inset-x-0 z-40 px-3 flex justify-center">
          <div className="bg-[#182238] dark:bg-[#121826] border border-transparent dark:border-white/15 text-white rounded-2xl shadow-2xl px-4 py-2.5 flex items-center justify-between gap-3 max-w-md w-full">
            <div className="flex items-center gap-2">
              <span className="bg-[#EE6C4D] text-white text-xs font-extrabold px-2 py-0.5 rounded-md">
                {selectedCodes.length}
              </span>
              <button
                type="button"
                onClick={() => setSelectedCodes([])}
                className="text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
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
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
              >
                <FolderInput className="w-3.5 h-3.5" />
                Move
              </button>
              <button
                type="button"
                onClick={() => handleDeleteFiles(selectedCodes)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-bold cursor-pointer"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleRenameSubmit}
            className="bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Rename Remote Video</h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">
                New Title
              </label>
              <input
                type="text"
                required
                value={editTitleInput}
                onChange={(e) => setEditTitleInput(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#161D2C] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 outline-none focus:border-[#182238]"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="flex-1 py-2 rounded-xl bg-slate-100 dark:bg-[#161D2C] text-slate-700 dark:text-zinc-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2 rounded-xl bg-[#182238] dark:bg-[#EE6C4D] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleRenameFolderSubmit}
            className="bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Rename Folder</h3>
              <button
                type="button"
                onClick={() => setEditFolderTarget(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">
                Folder Name
              </label>
              <input
                type="text"
                required
                autoFocus
                value={editFolderName}
                onChange={(e) => setEditFolderName(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#161D2C] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 outline-none focus:border-[#182238]"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditFolderTarget(null)}
                className="flex-1 py-2 rounded-xl bg-slate-100 dark:bg-[#161D2C] text-slate-700 dark:text-zinc-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2 rounded-xl bg-[#182238] dark:bg-[#EE6C4D] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateFolder}
            className="bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Create New Folder</h3>
                <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                  Inside: {activeFolderName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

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
                onClick={() => setNewFolderOpen(false)}
                className="flex-1 py-2 rounded-xl bg-slate-100 dark:bg-[#161D2C] text-slate-700 dark:text-zinc-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2 rounded-xl bg-[#EE6C4D] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleMoveSubmit}
            className="bg-white dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Move {moveTargets.length} File(s)
              </h3>
              <button
                type="button"
                onClick={() => setMoveModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">
                Destination Folder
              </label>
              <select
                value={targetMoveFldId}
                onChange={(e) => setTargetMoveFldId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#161D2C] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-zinc-200 outline-none"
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
                className="flex-1 py-2 rounded-xl bg-slate-100 dark:bg-[#161D2C] text-slate-700 dark:text-zinc-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2 rounded-xl bg-[#182238] dark:bg-[#EE6C4D] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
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