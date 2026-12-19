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
      const vidRes = await fetch('/api/videos')
      const data = await vidRes.json()
      if (!vidRes.ok) {
        setDbError(data?.error || `HTTP ${vidRes.status} error from /api/videos`)
      } else if (Array.isArray(data)) {
        setVideos(data)
        setDbError(null)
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
    <div className="min-h-screen flex flex-col pb-24">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      {/* Synthwave Hero Header */}
      <div className="hero">
        <div className="eyebrow">// ADMIN DASHBOARD</div>
        <h1>Uploaded Videos ({filteredVideos.length})</h1>
        <p>Page {safePage} of {totalPages} · Showing up to 100 transmissions per page.</p>
        <div className="grid-floor" />
      </div>

      <main className="max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 flex-1">
        {dbError && (
          <div
            className="mb-4 p-3 rounded-xl text-xs font-mono"
            style={{
              background: 'var(--card)',
              border: '1px solid var(--pink)',
              color: 'var(--pink)',
            }}
          >
            // SUPABASE ERROR: {dbError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          {/* Collection Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer"
              style={
                categoryFilter === 'all'
                  ? {
                      background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                      color: '#0d0221',
                      fontWeight: 700,
                    }
                  : {
                      background: 'var(--card)',
                      border: '1px solid var(--line)',
                      color: 'var(--sub)',
                    }
              }
            >
              All ({videos.length})
            </button>

            <button
              type="button"
              onClick={() => setCategoryFilter('gay')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer"
              style={
                categoryFilter === 'gay'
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
              Gay ({gayCount})
            </button>

            <button
              type="button"
              onClick={() => setCategoryFilter('straight')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer"
              style={
                categoryFilter === 'straight'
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
              Straight ({straightCount})
            </button>

            <button
              type="button"
              onClick={() => setCategoryFilter('untagged')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer"
              style={
                categoryFilter === 'untagged'
                  ? {
                      background: 'rgba(251, 191, 36, 0.16)',
                      border: '1px solid #fbbf24',
                      color: '#fbbf24',
                    }
                  : {
                      background: 'var(--card)',
                      border: '1px solid var(--line)',
                      color: 'var(--sub)',
                    }
              }
            >
              Untagged ({untaggedCount})
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={loading}
              onClick={fetchVideos}
              title="Refresh Videos"
              className="p-2 rounded-lg transition cursor-pointer disabled:opacity-50 hover:border-[var(--cyan)]"
              style={{
                background: 'var(--card)',
                border: '1px solid var(--line)',
                color: 'var(--ink)',
              }}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                style={{ color: loading ? 'var(--cyan)' : 'var(--ink)' }}
              />
            </button>

            <button
              type="button"
              onClick={toggleSelectPage}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer hover:border-[var(--cyan)]"
              style={{
                background: 'var(--card)',
                border: '1px solid var(--line)',
                color: 'var(--ink)',
              }}
            >
              {allOnPageSelected ? (
                <CheckSquare className="w-3.5 h-3.5" style={{ color: 'var(--pink)' }} />
              ) : (
                <Square className="w-3.5 h-3.5" style={{ color: 'var(--sub)' }} />
              )}
              {allOnPageSelected ? 'Deselect Page' : 'Select All'}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="video-grid">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="video-card animate-pulse">
                <div className="video-thumb" />
                <div className="video-meta">
                  <div className="h-3.5 w-3/4 rounded mb-1.5" style={{ background: 'var(--line)' }} />
                  <div className="h-2.5 w-1/2 rounded" style={{ background: 'var(--line)' }} />
                </div>
              </div>
            ))}
          </div>
        ) : paginatedVideos.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center py-16 rounded-xl border"
            style={{
              background: 'var(--card)',
              borderColor: 'var(--line)',
              color: 'var(--sub)',
            }}
          >
            <SearchX className="w-9 h-9 mb-2 opacity-60" style={{ color: 'var(--cyan)' }} />
            <p className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
              No uploaded videos found.
            </p>
          </div>
        ) : (
          <div className="video-grid">
            {paginatedVideos.map((video) => {
              const isSelected = selectedIds.includes(video.id)
              const cat = getCategory(video)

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
                        loading="lazy"
                      />
                    ) : (
                      <div
                        className="w-full h-full flex flex-col items-center justify-center gap-1"
                        style={{ color: 'var(--sub)' }}
                      >
                        <Film className="w-5 h-5 opacity-60" />
                        <span className="text-[10px] font-mono">PROCESSING</span>
                      </div>
                    )}

                    <div
                      className={`video-check ${
                        isSelected ? 'video-check-active' : 'video-check-idle'
                      }`}
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>

                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1 z-[2]">
                      <span
                        className="font-orbitron text-[8.5px] font-bold uppercase px-1.5 py-[2px] rounded"
                        style={
                          cat === 'straight'
                            ? {
                                background: 'rgba(13, 2, 33, 0.85)',
                                border: '1px solid var(--pink)',
                                color: 'var(--pink)',
                              }
                            : cat === 'gay'
                            ? {
                                background: 'rgba(13, 2, 33, 0.85)',
                                border: '1px solid var(--cyan)',
                                color: 'var(--cyan)',
                              }
                            : {
                                background: 'rgba(245, 158, 11, 0.9)',
                                color: '#0d0221',
                              }
                        }
                      >
                        {cat === 'untagged' ? 'No Tag' : cat}
                      </span>
                      {video.is_bookmarked && (
                        <span className="font-orbitron bg-emerald-500 text-[#0d0221] text-[8.5px] font-bold px-1.5 py-[2px] rounded">
                          BM
                        </span>
                      )}
                    </div>

                    <span className="video-duration">{video.duration || 'HD'}</span>
                  </div>

                  <div className="video-meta">
                    <h2 className="video-title">{video.title}</h2>
                    <div className="video-subtext">
                      {video.model && (
                        <span className="video-model-pill">{video.model}</span>
                      )}
                      <span className="truncate">
                        {formatCompactViews(video.views || 0)} views · {formatShortDate(video.created_at)}
                        {video.tags ? ` · ${video.tags}` : ''}
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {filteredVideos.length > 0 && (
          <div className="pagination mt-6">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => goToPage(safePage - 1)}
            >
              <ChevronLeft className="w-3.5 h-3.5 mr-1" />
              Previous
            </button>

            <span className="pg active">
              {safePage} / {totalPages}
            </span>

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => goToPage(safePage + 1)}
            >
              Next Page
              <ChevronRight className="w-3.5 h-3.5 ml-1" />
            </button>
          </div>
        )}
      </main>

      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 inset-x-0 z-40 px-3 flex justify-center">
          <div
            className="rounded-2xl shadow-2xl px-3.5 py-2.5 flex items-center gap-2 max-w-xl w-full justify-between backdrop-blur-md"
            style={{
              background: 'rgba(23, 10, 62, 0.94)',
              border: '1px solid var(--line)',
              boxShadow: '0 0 28px rgba(61, 243, 255, 0.2)',
              color: 'var(--ink)',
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
                {selectedIds.length}
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-[11px] hover:text-[var(--cyan)] underline cursor-pointer"
                style={{ color: 'var(--sub)' }}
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
                  className="p-2 rounded-lg transition cursor-pointer hover:border-[var(--cyan)]"
                  style={{
                    background: 'var(--card)',
                    border: '1px solid var(--line)',
                    color: 'var(--cyan)',
                  }}
                >
                  <Edit3 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => openActionModal('model')}
                title="Tag to Model"
                className="p-2 rounded-lg transition cursor-pointer hover:border-[var(--cyan)]"
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                }}
              >
                <UserPlus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openActionModal('tags')}
                title="Edit / Add Tags"
                className="p-2 rounded-lg transition cursor-pointer hover:border-[var(--cyan)]"
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                }}
              >
                <Tag className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openActionModal('bookmark')}
                title="Bookmark to MyVidster / X.com"
                className="p-2 rounded-lg transition cursor-pointer hover:border-[var(--cyan)]"
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                }}
              >
                <Bookmark className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openActionModal('delete')}
                title="Delete"
                className="p-2 rounded-lg transition cursor-pointer"
                style={{
                  background: 'rgba(239, 68, 68, 0.2)',
                  border: '1px solid rgba(239, 68, 68, 0.5)',
                  color: '#fca5a5',
                }}
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openActionModal('menu')}
                className="ml-1 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-orbitron text-[11px] font-bold cursor-pointer hover:brightness-110 transition"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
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
        <div className="min-h-screen flex items-center justify-center bg-[#0d0221]">
          <div
            className="w-9 h-9 rounded-full border-2 border-t-transparent animate-spin"
            style={{ borderColor: 'var(--cyan)', borderTopColor: 'transparent' }}
          />
        </div>
      }
    >
      <AdminHomeContent />
    </Suspense>
  )
}