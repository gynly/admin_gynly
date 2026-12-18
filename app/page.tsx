'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import TopBar from '@/app/components/TopBar'
import Sidebar from '@/app/components/Sidebar'
import MultiActionModal, { VideoItem } from '@/app/components/MultiActionModal'
import {
  Check,
  CheckSquare,
  Square,
  ChevronLeft,
  ChevronRight,
  Trash2,
  UserPlus,
  Tag,
  Bookmark,
  SearchX,
  SlidersHorizontal,
  Film,
  Edit3,
  RefreshCw,
} from 'lucide-react'

interface ServerStatusItem {
  url: string
  hostType: string
  filecode: string
  active: boolean | null
  statusText: string
}

interface HostApiItem {
  host_type: string
  is_active: boolean
}

const HOST_BADGE_STYLE: Record<string, { short: string; activeCls: string }> = {
  vidara: { short: 'Vd', activeCls: 'bg-[#F97316] text-white' },
  byse: { short: 'By', activeCls: 'bg-[#3B82F6] text-white' },
  voe: { short: 'Vo', activeCls: 'bg-[#06B6D4] text-white' },
  dood: { short: 'Dd', activeCls: 'bg-[#EAB308] text-slate-950' },
  lulu: { short: 'Lu', activeCls: 'bg-[#EC4899] text-white' },
}

function getHostOrderRank(hostType: string): number {
  const order = ['vidara', 'byse', 'voe', 'dood', 'lulu']
  const idx = order.indexOf(hostType.toLowerCase())
  return idx === -1 ? 99 : idx
}

function HostLogoBadge({
  hostType,
  state,
}: {
  hostType: string
  state: 'live' | 'dead' | 'checking'
}) {
  const t = hostType.toLowerCase()
  const style = HOST_BADGE_STYLE[t] || {
    short: t.slice(0, 2).toUpperCase(),
    activeCls: 'bg-violet-600 text-white',
  }

  const circleCls =
    state === 'live'
      ? `${style.activeCls} ring-1 ring-white/50 shadow-md`
      : state === 'dead'
      ? 'bg-zinc-600/85 text-zinc-300 opacity-80 grayscale ring-1 ring-white/25 shadow-sm'
      : 'bg-black/45 text-white/70 animate-pulse ring-1 ring-white/20'

  return (
    <span
      title={`${hostType.toUpperCase()}: ${
        state === 'live' ? 'Live' : state === 'dead' ? 'Dead / Missing' : 'Checking...'
      }`}
      className={`relative w-4 h-4 sm:w-[18px] sm:h-[18px] rounded-full flex items-center justify-center text-[7.5px] sm:text-[8px] font-extrabold leading-none tracking-tight select-none pointer-events-none ${circleCls}`}
    >
      <span>{style.short}</span>
      {state === 'dead' && (
        <svg
          viewBox="0 0 20 20"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <line
            x1="3"
            y1="3"
            x2="17"
            y2="17"
            stroke="rgba(0,0,0,0.65)"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <line
            x1="3"
            y1="3"
            x2="17"
            y2="17"
            stroke="#ffffff"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      )}
    </span>
  )
}

function getTagSet(tags?: string | null): Set<string> {
  if (!tags) return new Set()
  return new Set(
    tags
      .split(',')
      .map((t) => t.trim().replace(/^#/, '').toLowerCase())
      .filter(Boolean)
  )
}

function getCategory(video: VideoItem): 'straight' | 'gay' | 'untagged' {
  const tags = getTagSet(video.tags)
  if (tags.has('straight') || tags.has('str8')) return 'straight'
  if (tags.has('gay')) return 'gay'
  return 'untagged'
}

function formatCompactViews(n: number): string {
  if (!n || n < 0) return '0'
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`
  return String(n)
}

function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return 'Recently'
  try {
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return 'Recently'
  }
}

function AdminHomeContent() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [videos, setVideos] = useState<VideoItem[]>([])
  const [availableHosts, setAvailableHosts] = useState<string[]>([])
  const [statusMap, setStatusMap] = useState<Record<number, ServerStatusItem[]>>({})
  const [checkingStatuses, setCheckingStatuses] = useState(false)
  const [loading, setLoading] = useState(true)
  const [dbError, setDbError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'gay' | 'straight' | 'untagged'>('all')
  const [isMenuOpen, setIsMenuOpen] = useState(false)

  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [modalTab, setModalTab] = useState<'menu' | 'edit' | 'delete' | 'model' | 'tags' | 'bookmark'>('menu')

  const ITEMS_PER_PAGE = 100
  const currentPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1)

  const fetchVideos = async () => {
    setLoading(true)
    try {
      const [vidRes, apiRes] = await Promise.all([
        fetch('/api/videos'),
        fetch('/api/host-apis'),
      ])

      const data = await vidRes.json()
      if (!vidRes.ok) {
        setDbError(data?.error || `HTTP ${vidRes.status} error from /api/videos`)
      } else if (Array.isArray(data)) {
        setVideos(data)
        setDbError(null)
      }

      if (apiRes.ok) {
        const apiData = await apiRes.json()
        if (Array.isArray(apiData)) {
          const activeHostList = Array.from(
            new Set(
              (apiData as HostApiItem[])
                .filter((a) => a.is_active && a.host_type && a.host_type.toLowerCase() !== 'myvidster')
                .map((a) => a.host_type.toLowerCase())
            )
          ).sort((a, b) => getHostOrderRank(a) - getHostOrderRank(b))
          setAvailableHosts(activeHostList)
        }
      }
    } catch (e) {
      console.error('Fetch Videos Error:', e)
      setDbError('Network error while connecting to /api/videos')
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchVideos()
  }, [])

  const gayCount = videos.filter((v) => getCategory(v) === 'gay').length
  const straightCount = videos.filter((v) => getCategory(v) === 'straight').length
  const untaggedCount = videos.filter((v) => getCategory(v) === 'untagged').length

  const filteredVideos = videos.filter((v) => {
    const cat = getCategory(v)
    if (categoryFilter !== 'all' && cat !== categoryFilter) return false

    const q = searchQuery.toLowerCase()
    if (!q) return true
    return (
      v.title?.toLowerCase().includes(q) ||
      v.model?.toLowerCase().includes(q) ||
      v.tags?.toLowerCase().includes(q)
    )
  })

  const totalPages = Math.max(1, Math.ceil(filteredVideos.length / ITEMS_PER_PAGE))
  const safePage = Math.min(currentPage, totalPages)
  const startIndex = (safePage - 1) * ITEMS_PER_PAGE
  const paginatedVideos = filteredVideos.slice(startIndex, startIndex + ITEMS_PER_PAGE)

  const runBatchStatusCheck = async (targetVideos: VideoItem[], force = false) => {
    if (targetVideos.length === 0) return
    setCheckingStatuses(true)
    const CHUNK_SIZE = 8
    for (let i = 0; i < targetVideos.length; i += CHUNK_SIZE) {
      const chunk = targetVideos.slice(i, i + CHUNK_SIZE).map((v) => ({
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
            setStatusMap((prev) => ({ ...prev, ...data.results }))
          }
        }
      } catch {
        // continue next chunk
      }
    }
    setCheckingStatuses(false)
  }

  useEffect(() => {
    if (loading || paginatedVideos.length === 0) return
    const unchecked = paginatedVideos.filter((v) => !statusMap[v.id])
    if (unchecked.length > 0) {
      runBatchStatusCheck(unchecked, false)
    }
  }, [loading, safePage, categoryFilter, searchQuery, videos])

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const toggleSelectPage = () => {
    const pageIds = paginatedVideos.map((v) => v.id)
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id))
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)))
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])))
    }
  }

  const selectedVideos = videos.filter((v) => selectedIds.includes(v.id))

  const openActionModal = (tab: 'menu' | 'edit' | 'delete' | 'model' | 'tags' | 'bookmark') => {
    setModalTab(tab)
    setModalOpen(true)
  }

  const goToPage = (page: number) => {
    router.push(`/?page=${page}`)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const allOnPageSelected =
    paginatedVideos.length > 0 &&
    paginatedVideos.every((v) => selectedIds.includes(v.id))

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#0B0E14] pb-20 transition-colors">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <main className="max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 flex-1">
        {dbError && (
          <div className="mb-4 p-3 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 font-medium">
            Supabase Error: {dbError}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h1 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
              Uploaded Videos ({filteredVideos.length})
            </h1>
            <p className="text-[11px] text-slate-400 dark:text-zinc-500">
              Page {safePage} of {totalPages} • Showing up to 100 per page
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={checkingStatuses || paginatedVideos.length === 0}
              onClick={() => runBatchStatusCheck(paginatedVideos, true)}
              title="Re-check Live Host Status"
              className="p-2 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-200 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingStatuses ? 'animate-spin text-[#EE6C4D]' : ''}`} />
            </button>

            <button
              type="button"
              onClick={toggleSelectPage}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-100 dark:bg-[#161D2C] hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition cursor-pointer"
            >
              {allOnPageSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-[#EE6C4D]" />
              ) : (
                <Square className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
              )}
              {allOnPageSelected ? 'Deselect Page' : 'Select All'}
            </button>
          </div>
        </div>

        {/* Collection Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 mb-4">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border transition cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-[#182238] dark:bg-white text-white dark:text-[#0B0E14] border-transparent'
                : 'bg-slate-50 dark:bg-[#161920] text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:border-slate-300'
            }`}
          >
            All ({videos.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('gay')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border transition cursor-pointer ${
              categoryFilter === 'gay'
                ? 'bg-[#EE6C4D] text-white border-[#EE6C4D]'
                : 'bg-slate-50 dark:bg-[#161920] text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:border-[#EE6C4D]'
            }`}
          >
            Gay ({gayCount})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('straight')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border transition cursor-pointer ${
              categoryFilter === 'straight'
                ? 'bg-sky-500 text-white border-sky-500'
                : 'bg-slate-50 dark:bg-[#161920] text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:border-sky-500'
            }`}
          >
            Straight ({straightCount})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('untagged')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border transition cursor-pointer ${
              categoryFilter === 'untagged'
                ? 'bg-amber-500 text-white border-amber-500'
                : 'bg-slate-50 dark:bg-[#161920] text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:border-amber-500'
            }`}
          >
            Untagged ({untaggedCount})
          </button>
        </div>

        {loading ? (
          <div className="video-grid">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="flex flex-col gap-1.5">
                <div className="aspect-video w-full rounded-md bg-slate-100 dark:bg-[#161920] animate-pulse" />
                <div className="h-3.5 w-3/4 bg-slate-100 dark:bg-[#161920] rounded animate-pulse" />
                <div className="h-3 w-1/2 bg-slate-100 dark:bg-[#161920] rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : paginatedVideos.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400 dark:text-zinc-500">
            <SearchX className="w-10 h-10 mb-2 opacity-60" />
            <p className="text-sm font-semibold text-slate-700 dark:text-zinc-300">No uploaded videos found.</p>
          </div>
        ) : (
          <div className="video-grid">
            {paginatedVideos.map((video) => {
              const isSelected = selectedIds.includes(video.id)
              const cat = getCategory(video)
              const checkedServers = statusMap[video.id]

              const hostTypesToDisplay = Array.from(
                new Set([
                  ...availableHosts,
                  ...(checkedServers || [])
                    .map((s) => s.hostType.toLowerCase())
                    .filter((t) => t && t !== 'unknown'),
                ])
              ).sort((a, b) => getHostOrderRank(a) - getHostOrderRank(b))

              return (
                <div
                  key={video.id}
                  onClick={() => toggleSelect(video.id)}
                  className={`group video-card ${isSelected ? 'video-card-selected' : ''}`}
                >
                  <div className="video-thumb">
                    {video.thumbnail_url ? (
                      <img
                        src={video.thumbnail_url}
                        alt={video.title}
                        className="video-thumb-img"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 dark:text-zinc-500 gap-1">
                        <Film className="w-5 h-5 opacity-60" />
                        <span className="text-[10px]">Processing</span>
                      </div>
                    )}

                    <div
                      className={`video-check ${
                        isSelected ? 'video-check-active' : 'video-check-idle'
                      }`}
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>

                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                      <span
                        className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-[4px] ${
                          cat === 'straight'
                            ? 'bg-sky-600/90 text-white'
                            : cat === 'gay'
                            ? 'bg-[#EE6C4D]/90 text-white'
                            : 'bg-amber-500/90 text-white'
                        }`}
                      >
                        {cat === 'untagged' ? 'No Tag' : cat}
                      </span>
                      {video.is_bookmarked && (
                        <span className="bg-emerald-600/90 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-[4px]">
                          BM
                        </span>
                      )}
                    </div>

                    {/* Vertical Host Status Indicators (right side, below GAY/BM and above duration) */}
                    {hostTypesToDisplay.length > 0 && (
                      <div className="absolute top-7 right-1.5 flex flex-col gap-[3px] z-10 pointer-events-none">
                        {hostTypesToDisplay.map((hostType) => {
                          let state: 'live' | 'dead' | 'checking' = 'checking'
                          if (checkedServers) {
                            const matching = checkedServers.filter(
                              (s) => s.hostType.toLowerCase() === hostType
                            )
                            if (matching.some((m) => m.active === true)) {
                              state = 'live'
                            } else {
                              state = 'dead'
                            }
                          }
                          return (
                            <HostLogoBadge key={hostType} hostType={hostType} state={state} />
                          )
                        })}
                      </div>
                    )}

                    <span className="video-duration">{video.duration || 'HD'}</span>
                  </div>

                  <div className="video-meta">
                    <h2 className="video-title group-hover:text-[#EE6C4D]">{video.title}</h2>
                    <div className="video-subtext">
                      {video.model && (
                        <span className="video-model-pill">{video.model}</span>
                      )}
                      <span className="truncate">
                        {formatCompactViews(video.views || 0)} views • {formatShortDate(video.created_at)}
                        {video.tags ? ` • ${video.tags}` : ''}
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {filteredVideos.length > 0 && (
          <div className="flex justify-center items-center gap-3 mt-8">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => goToPage(safePage - 1)}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-md bg-slate-100 dark:bg-[#161920] hover:bg-slate-200 dark:hover:bg-white/10 disabled:opacity-40 text-xs font-semibold text-slate-800 dark:text-zinc-200 border border-slate-200 dark:border-white/10 transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>

            <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Page {safePage} / {totalPages}
            </span>

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => goToPage(safePage + 1)}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-md bg-slate-100 dark:bg-[#161920] hover:bg-slate-200 dark:hover:bg-white/10 disabled:opacity-40 text-xs font-semibold text-slate-800 dark:text-zinc-200 border border-slate-200 dark:border-white/10 transition cursor-pointer"
            >
              Next Page
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </main>

      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 inset-x-0 z-40 px-3 flex justify-center">
          <div className="bg-[#182238] dark:bg-[#121826] border border-transparent dark:border-white/15 text-white rounded-2xl shadow-2xl px-3.5 py-2.5 flex items-center gap-2 max-w-xl w-full justify-between">
            <div className="flex items-center gap-2">
              <span className="bg-[#EE6C4D] text-white text-xs font-extrabold px-2 py-0.5 rounded-md">
                {selectedIds.length}
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
              >
                Clear
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {selectedIds.length === 1 && (
                <button
                  type="button"
                  onClick={() => openActionModal('edit')}
                  title="Edit Video Details"
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => openActionModal('model')}
                title="Tag to Model"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openActionModal('tags')}
                title="Edit / Add Tags"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <Tag className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openActionModal('bookmark')}
                title="Bookmark to MyVidster / X.com"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <Bookmark className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openActionModal('delete')}
                title="Delete"
                className="p-2 rounded-lg bg-red-500/80 hover:bg-red-600 text-white transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openActionModal('menu')}
                className="ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EE6C4D] hover:opacity-90 text-xs font-bold text-white cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Actions
              </button>
            </div>
          </div>
        </div>
      )}

      <MultiActionModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        selectedVideos={selectedVideos}
        initialTab={modalTab}
        onSuccess={() => {
          setSelectedIds([])
          setStatusMap({})
          fetchVideos()
        }}
      />
    </div>
  )
}

export default function AdminHomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-white dark:bg-[#0B0E14]">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-[#EE6C4D]" />
        </div>
      }
    >
      <AdminHomeContent />
    </Suspense>
  )
}