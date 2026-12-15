'use client'

import { useState, useEffect } from 'react'
import {
  X,
  Trash2,
  UserPlus,
  Tag,
  Bookmark,
  ExternalLink,
  Loader2,
  Check,
  AlertTriangle,
  Plus,
  Link2,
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

type ActionTab = 'menu' | 'delete' | 'model' | 'tags' | 'bookmark'

interface MultiActionModalProps {
  isOpen: boolean
  onClose: () => void
  selectedVideos: VideoItem[]
  initialTab?: ActionTab
  onSuccess: () => void
}

export default function MultiActionModal({
  isOpen,
  onClose,
  selectedVideos,
  initialTab = 'menu',
  onSuccess,
}: MultiActionModalProps) {
  const [tab, setTab] = useState<ActionTab>(initialTab)
  const [busy, setBusy] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [models, setModels] = useState<ModelItem[]>([])
  const [modelInput, setModelInput] = useState('')
  const [tagsInput, setTagsInput] = useState('')

  // Bookmark State
  const [bookmarkPlatform, setBookmarkPlatform] = useState<'myvidster' | 'x'>('myvidster')
  const [mvAccounts, setMvAccounts] = useState<MyVidsterAccount[]>([])
  const [mvChannels, setMvChannels] = useState<MyVidsterChannel[]>([])
  const [selectedAccountId, setSelectedAccountId] = useState<string>('')
  const [selectedChannelId, setSelectedChannelId] = useState<string>('')
  const [privacy, setPrivacy] = useState<'2' | '0' | '1'>('2')
  const [siteUrl, setSiteUrl] = useState('https://gaynly.site')
  const [mvProgress, setMvProgress] = useState<string>('')
  const [xTweetText, setXTweetText] = useState('')

  // Paste Channel URL Modal
  const [channelModalOpen, setChannelModalOpen] = useState(false)
  const [channelUrlInput, setChannelUrlInput] = useState('')
  const [savingChannel, setSavingChannel] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    setTab(initialTab)
    setStatusMsg(null)
    setMvProgress('')

    const savedDomain = localStorage.getItem('gaynly_client_domain')
    const baseDomain = savedDomain || 'https://gaynly.site'
    setSiteUrl(baseDomain)

    const tweetLines = selectedVideos
      .slice(0, 3)
      .map((v) => `${v.title}\n${baseDomain.replace(/\/+$/, '')}/player/${v.id}`)
      .join('\n\n')
    setXTweetText(tweetLines)

    fetch('/api/models')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d)) setModels(d)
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

  if (!isOpen) return null

  const selectedIds = selectedVideos.map((v) => v.id)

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
      onSuccess()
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
      onSuccess()
      onClose()
    } catch (e) {
      setStatusMsg({ type: 'err', text: e instanceof Error ? e.message : 'Failed to tag model' })
    }
    setBusy(false)
  }

  const handleAddTags = async () => {
    if (!tagsInput.trim()) return
    setBusy(true)
    setStatusMsg(null)
    try {
      const res = await fetch('/api/videos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: selectedIds,
          action: 'add_tags',
          tags: tagsInput.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to add tags')
      onSuccess()
      onClose()
    } catch (e) {
      setStatusMsg({ type: 'err', text: e instanceof Error ? e.message : 'Failed to add tags' })
    }
    setBusy(false)
  }

  // 1-Click Paste Channel URL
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
      setMvChannels((prev) => prev.filter((c) => c.channel_id !== chId))
      if (selectedChannelId === chId) {
        setSelectedChannelId(mvChannels[0]?.channel_id || '')
      }
    } catch {
      // silent
    }
  }

  const handleMyVidsterQueue = async () => {
    if (!selectedAccountId) {
      setStatusMsg({ type: 'err', text: 'Please add a MyVidster account in API Credentials first.' })
      return
    }
    if (!selectedChannelId) {
      setStatusMsg({ type: 'err', text: 'Please select or add a Channel first.' })
      return
    }
    localStorage.setItem('gaynly_client_domain', siteUrl)
    setBusy(true)
    setStatusMsg(null)

    let successCount = 0
    let lastError = ''

    for (let i = 0; i < selectedVideos.length; i++) {
      const vid = selectedVideos[i]
      setMvProgress(`[${i + 1}/${selectedVideos.length}] Bookmarking: ${vid.title}`)

      try {
        const res = await fetch('/api/myvidster', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'bookmark_video',
            accountId: selectedAccountId,
            channelId: selectedChannelId,
            privacy,
            siteUrl,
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

      if (i < selectedVideos.length - 1) {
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

    if (successCount === selectedVideos.length) {
      setStatusMsg({ type: 'ok', text: `Success! ${successCount} video(s) bookmarked to MyVidster.` })
      onSuccess()
    } else {
      setStatusMsg({
        type: 'err',
        text: `${successCount} / ${selectedVideos.length} succeeded. Error: ${lastError}`,
      })
    }
  }

  const handlePostToX = async () => {
    localStorage.setItem('gaynly_client_domain', siteUrl)
    const intentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(xTweetText)}`
    window.open(intentUrl, '_blank', 'noopener,noreferrer')

    await fetch('/api/videos', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selectedIds, action: 'mark_bookmarked' }),
    })
    onSuccess()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 select-none">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 shadow-2xl flex flex-col max-h-[88vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Bulk Actions ({selectedVideos.length} selected)
            </h3>
            <p className="text-[11px] text-slate-400">
              {tab === 'menu' && 'Choose an action to apply'}
              {tab === 'delete' && 'Confirm permanent deletion'}
              {tab === 'model' && 'Assign performer / model'}
              {tab === 'tags' && 'Append tags to selected videos'}
              {tab === 'bookmark' && 'Syndicate to MyVidster or X.com'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {statusMsg && (
          <div
            className={`mb-3 p-2.5 rounded-lg border text-xs font-semibold ${
              statusMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        {/* TAB 0: MENU */}
        {tab === 'menu' && (
          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => setTab('model')}
              className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-[#182238] hover:bg-slate-50 transition text-left cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <UserPlus className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-900">Tag to a Model</p>
                <p className="text-[11px] text-slate-500">Assign or create creator name</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('tags')}
              className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-[#182238] hover:bg-slate-50 transition text-left cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <Tag className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-900">Add Tags</p>
                <p className="text-[11px] text-slate-500">Append comma-separated tags</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('bookmark')}
              className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-[#EE6C4D] hover:bg-slate-50 transition text-left cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-orange-50 text-[#EE6C4D] flex items-center justify-center shrink-0">
                <Bookmark className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-900">Bookmark to MyVidster / X.com</p>
                <p className="text-[11px] text-slate-500">Auto-queue or post link</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('delete')}
              className="flex items-center gap-3 p-3 rounded-xl border border-red-200 bg-red-50/40 hover:bg-red-50 transition text-left cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-red-700">Delete Selected Videos</p>
                <p className="text-[11px] text-red-500">Remove from Supabase database</p>
              </div>
            </button>
          </div>
        )}

        {/* TAB 1: DELETE */}
        {tab === 'delete' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <p className="text-xs text-red-700 leading-relaxed">
                Are you sure you want to delete <strong>{selectedVideos.length}</strong> video(s)? This cannot be undone.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTab('menu')}
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 cursor-pointer"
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
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Model / Creator Name
              </label>
              <input
                type="text"
                value={modelInput}
                onChange={(e) => setModelInput(e.target.value)}
                placeholder="Type model name..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 outline-none"
              />
            </div>

            {models.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {models.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModelInput(m.name)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold border bg-slate-50 text-slate-700 border-slate-200 hover:border-[#EE6C4D] cursor-pointer"
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTab('menu')}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleAssignModel}
                disabled={busy || !modelInput.trim()}
                className="flex-1 py-2.5 rounded-xl bg-[#182238] text-white text-xs font-bold cursor-pointer"
              >
                Save Model
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: TAGS */}
        {tab === 'tags' && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Tags to Append (comma-separated, without #)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="asian, twink, hd"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 outline-none"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTab('menu')}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleAddTags}
                disabled={busy || !tagsInput.trim()}
                className="flex-1 py-2.5 rounded-xl bg-[#EE6C4D] text-white text-xs font-bold cursor-pointer"
              >
                Add Tags
              </button>
            </div>
          </div>
        )}

        {/* TAB 4: BOOKMARK */}
        {tab === 'bookmark' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setBookmarkPlatform('myvidster')}
                className={`py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  bookmarkPlatform === 'myvidster' ? 'bg-white text-[#182238] shadow-sm' : 'text-slate-500'
                }`}
              >
                MyVidster
              </button>
              <button
                type="button"
                onClick={() => setBookmarkPlatform('x')}
                className={`py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  bookmarkPlatform === 'x' ? 'bg-white text-[#182238] shadow-sm' : 'text-slate-500'
                }`}
              >
                X.com (Twitter)
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Client Site Domain
              </label>
              <input
                type="text"
                value={siteUrl}
                onChange={(e) => setSiteUrl(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 outline-none"
              />
            </div>

            {bookmarkPlatform === 'myvidster' ? (
              <div className="space-y-2.5">
                {mvAccounts.length === 0 ? (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">
                    No MyVidster API credentials found. Add one in <strong>API Credentials</strong> first!
                  </p>
                ) : (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Account</label>
                      <select
                        value={selectedAccountId}
                        onChange={(e) => setSelectedAccountId(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs outline-none"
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
                        <label className="text-[11px] font-bold text-slate-600">
                          Channel <span className="text-red-500">*</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setChannelModalOpen(true)}
                          className="text-[11px] font-bold text-[#EE6C4D] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> Add Channel URL
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={selectedChannelId}
                          onChange={(e) => setSelectedChannelId(e.target.value)}
                          className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none"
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
                            className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 cursor-pointer"
                            title="Delete Selected Channel"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Visibility (MyVidster)
                      </label>
                      <select
                        value={privacy}
                        onChange={(e) => setPrivacy(e.target.value as '2' | '0' | '1')}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs outline-none"
                      >
                        <option value="2">Adult Public (Recommended)</option>
                        <option value="0">Family-Friendly Public</option>
                        <option value="1">Private (Owner-Only)</option>
                      </select>
                    </div>

                    {mvProgress && (
                      <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-[11px] font-semibold text-blue-700">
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
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleMyVidsterQueue}
                    disabled={busy || mvAccounts.length === 0 || !selectedChannelId}
                    className="flex-1 py-2.5 rounded-xl bg-[#EE6C4D] hover:opacity-90 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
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
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('menu')}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handlePostToX}
                    className="flex-1 py-2.5 rounded-xl bg-black text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleAddChannelByUrl}
            className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-4 space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-[#EE6C4D]" />
                Paste Channel Link
              </h4>
              <button
                type="button"
                onClick={() => setChannelModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                MyVidster Channel URL
              </label>
              <input
                type="text"
                required
                autoFocus
                placeholder="https://www.myvidster.com/channel/4933155/Str8"
                value={channelUrlInput}
                onChange={(e) => setChannelUrlInput(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-mono outline-none focus:border-[#182238]"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Auto-extracts the ID and Channel Name (e.g. &ldquo;Str8&rdquo;) and saves to Supabase.
              </p>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setChannelModalOpen(false)}
                className="flex-1 py-2 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingChannel || !channelUrlInput.trim()}
                className="flex-1 py-2 rounded-xl bg-[#EE6C4D] text-xs font-bold text-white flex items-center justify-center gap-1 cursor-pointer"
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