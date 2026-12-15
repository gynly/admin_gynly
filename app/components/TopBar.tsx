'use client'

import Link from 'next/link'
import { Menu, Search } from 'lucide-react'

interface TopBarProps {
  onOpenMenu: () => void
  searchQuery: string
  onSearchChange: (query: string) => void
}

export default function TopBar({ onOpenMenu, searchQuery, onSearchChange }: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0D1119]/95 backdrop-blur-sm border-b border-slate-100 dark:border-white/10 px-3 sm:px-6 h-14 flex items-center justify-between gap-3 select-none transition-colors">
      {/* Left: Brand Logo + Admin Pill */}
      <Link href="/" className="flex items-center gap-1.5 shrink-0 no-underline">
        <span className="text-[22px] font-black tracking-tight">
          <span className="text-[#182238] dark:text-white">GAY</span>
          <span className="text-[#EE6C4D]">Nly</span>
        </span>
        <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#161D2C] text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
          ADMIN
        </span>
      </Link>

      {/* Center: Search Bar */}
      <div className="flex-1 max-w-md relative">
        <Search className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search uploaded videos..."
          className="w-full bg-[#F1F3F6] dark:bg-[#161D2C] border border-slate-200/80 dark:border-white/10 focus:border-slate-300 dark:focus:border-white/25 focus:bg-white dark:focus:bg-[#161D2C] rounded-lg pl-9 pr-3 py-1.5 text-sm text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none transition"
        />
      </div>

      {/* Right: Hamburger Menu */}
      <button
        onClick={onOpenMenu}
        type="button"
        aria-label="Open Menu"
        className="p-1.5 rounded-lg text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer shrink-0"
      >
        <Menu className="w-6 h-6" />
      </button>
    </header>
  )
}