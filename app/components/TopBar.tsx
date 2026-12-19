'use client'

import Link from 'next/link'

interface TopBarProps {
  onOpenMenu: () => void
  searchQuery: string
  onSearchChange: (query: string) => void
}

export default function TopBar({ onOpenMenu, searchQuery, onSearchChange }: TopBarProps) {
  return (
    <header className="topbar select-none">
      <button
        onClick={onOpenMenu}
        type="button"
        aria-label="Open Menu"
        className="burger"
      >
        <span />
        <span />
        <span />
      </button>

      <Link href="/" className="flex items-center gap-2 shrink-0 no-underline">
        <span className="logo">GAYNly</span>
        <span
          className="font-orbitron text-[8.5px] font-bold uppercase tracking-wider px-1.5 py-[2px] rounded"
          style={{
            background: 'rgba(255, 62, 200, 0.14)',
            border: '1px solid rgba(255, 62, 200, 0.45)',
            color: 'var(--pink)',
          }}
        >
          ADMIN
        </span>
      </Link>

      <div className="search">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search uploaded videos…"
        />
      </div>
    </header>
  )
}