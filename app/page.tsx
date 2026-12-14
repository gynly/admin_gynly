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
} from 'lucide-react'

function AdminHomeContent() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [videos, setVideos] = useState<VideoItem[]>([])
  const [loading, setLoading] = useState(true)
  const [dbError, setDbError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [isMenuOpen, setIsMenuOpen] = useState(false)

  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [modalTab, setModalTab] = useState<'menu' | 'delete' | 'model' | 'tags' | 'bookmark'>('menu')

  const ITEMS_PER_PAGE = 100
  const currentPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10))

  const fetchVideos = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/videos')
      const data = await res.json()
      if (!res.ok) {
        setDbError(data?.error || `HTTP ${res.status} error from /api/videos`)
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

  const filteredVideos = videos.filter((v) => {
    const q = searchQuery.toLowerCase()
    if (!q) return true
    return (
      v.title?.toLowerCase().includes(q) ||
      v.model?.toLowerCase().includes(q) ||
      v.tags?.toLowerCase().includes(q)
    )
  })

  const totalPages = Math.max(1, Math.ceil(filteredVideos.length / ITEMS_PER_PAGE))
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE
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

  const openActionModal = (tab: 'menu' | 'delete' | 'model' | 'tags' | 'bookmark') => {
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
    <div className="min-h-screen flex flex-col bg-white pb-20">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <main className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 flex-1">
        {dbError && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
            Supabase Error: {dbError}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mb-4">
          <div>
            <h1 className="text-sm sm:text-base font-bold text-slate-900">
              Uploaded Videos ({filteredVideos.length})
            </h1>
            <p className="text-[11px] text-slate-400">
              Page {currentPage} of {totalPages} • Showing up to 100 per page
            </p>
          </div>

          <button
            type="button"
            onClick={toggleSelectPage}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-slate-700 transition cursor-pointer"
          >
            {allOnPageSelected ? (
              <CheckSquare className="w-3.5 h-3.5 text-[#EE6C4D]" />
            ) : (
              <Square className="w-3.5 h-3.5 text-slate-500" />
            )}
            {allOnPageSelected ? 'Deselect Page' : 'Select All'}
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-5">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="flex flex-col gap-2">
                <div className="aspect-video w-full rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-3.5 w-3/4 bg-slate-100 rounded animate-pulse" />
                <div className="h-3 w-1/2 bg-slate-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : paginatedVideos.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <SearchX className="w-10 h-10 mb-2 opacity-60" />
            <p className="text-sm font-semibold text-slate-700">No uploaded videos found.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:gap-5">
            {paginatedVideos.map((video) => {
              const isSelected = selectedIds.includes(video.id)

              return (
                <div
                  key={video.id}
                  onClick={() => toggleSelect(video.id)}
                  className={`group cursor-pointer flex flex-col rounded-xl transition ${
                    isSelected ? 'ring-2 ring-[#EE6C4D] ring-offset-2' : ''
                  }`}
                >
                  <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-slate-100">
                    {video.thumbnail_url ? (
                      <img
                        src={video.thumbnail_url}
                        alt={video.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1">
                        <Film className="w-5 h-5 opacity-60" />
                        <span className="text-[10px]">Processing</span>
                      </div>
                    )}

                    <div
                      className={`absolute top-2 left-2 w-6 h-6 rounded-md flex items-center justify-center border transition shadow-sm ${
                        isSelected
                          ? 'bg-[#EE6C4D] border-[#EE6C4D] text-white'
                          : 'bg-black/50 border-white/60 text-transparent group-hover:bg-black/70'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>

                    {video.is_bookmarked && (
                      <span className="absolute top-2 right-2 bg-emerald-600/90 text-white text-[9px] font-bold px-1.5 py-0.5 rounded">
                        Bookmarked
                      </span>
                    )}

                    <span className="absolute bottom-1.5 right-1.5 bg-black/75 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded font-mono">
                      {video.duration || 'HD'}
                    </span>
                  </div>

                  <div className="pt-2 flex flex-col gap-0.5">
                    <h2 className="text-[13px] sm:text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                      {video.title}
                    </h2>
                    <p className="text-[11px] text-slate-500 truncate">
                      {video.model || 'No Model'} • {(video.views || 0).toLocaleString()} views
                      {video.tags ? ` • ${video.tags}` : ''}
                    </p>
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
              disabled={currentPage <= 1}
              onClick={() => goToPage(currentPage - 1)}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-xs font-semibold text-slate-800 border border-slate-200 transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>

            <span className="text-xs font-semibold text-slate-500">
              Page {currentPage} / {totalPages}
            </span>

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => goToPage(currentPage + 1)}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-xs font-semibold text-slate-800 border border-slate-200 transition cursor-pointer"
            >
              Next Page
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </main>

      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 inset-x-0 z-40 px-3 flex justify-center">
          <div className="bg-[#182238] text-white rounded-2xl shadow-2xl px-3.5 py-2.5 flex items-center gap-2 max-w-xl w-full justify-between">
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
                title="Add Tags"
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
        <div className="min-h-screen flex items-center justify-center bg-white">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-[#EE6C4D]" />
        </div>
      }
    >
      <AdminHomeContent />
    </Suspense>
  )
}