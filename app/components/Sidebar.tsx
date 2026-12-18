'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  X,
  LayoutGrid,
  KeyRound,
  PlusSquare,
  Zap,
  HardDrive,
  RefreshCw,
  Sun,
  Moon,
} from 'lucide-react'
import { useTheme } from './ThemeProvider'

interface SidebarProps {
  isOpen: boolean
  onClose: () => void
}

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const pathname = usePathname()
  const { theme, toggleTheme } = useTheme()
  
  if (!isOpen) return null
  
  const navItems = [
    { href: '/', label: 'Uploaded Videos', icon: LayoutGrid },
    { href: '/api-manager', label: 'API Credentials', icon: KeyRound },
    { href: '/add', label: 'Add / Import Videos', icon: PlusSquare },
    { href: '/remote-inject', label: 'Remote Inject', icon: Zap },
    { href: '/remote-hosts', label: 'Remote Hosts', icon: HardDrive },
    { href: '/reconcile', label: 'Reconcile Hosts', icon: RefreshCw },
  ]
  
  return (
    <div className="fixed inset-0 z-50 flex justify-end select-none">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Slim Slide-out Drawer */}
      <div className="relative w-56 max-w-[75vw] bg-white dark:bg-[#0D1119] border-l border-slate-100 dark:border-white/10 h-full shadow-2xl p-4 flex flex-col z-10 transition-colors">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/10 mb-3">
          <div className="flex items-center gap-1.5">
            <span className="text-lg font-black tracking-tight">
              <span className="text-[#182238] dark:text-white">GAY</span>
              <span className="text-[#EE6C4D]">Nly</span>
            </span>
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#161D2C] text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
              ADMIN
            </span>
          </div>
          <button
            onClick={onClose}
            type="button"
            aria-label="Close Menu"
            className="p-1 rounded-md text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Day / Night Mode Toggle */}
        <div className="bg-slate-50 dark:bg-[#121826] border border-slate-200/80 dark:border-white/10 rounded-xl p-2 mb-3 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-700 dark:text-zinc-200 flex items-center gap-2">
            {theme === 'dark' ? (
              <Moon className="w-3.5 h-3.5 text-[#EE6C4D]" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-500" />
            )}
            {theme === 'dark' ? 'Night Mode' : 'Day Mode'}
          </span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle Day/Night Mode"
            className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer flex items-center ${
              theme === 'dark' ? 'bg-[#EE6C4D] justify-end' : 'bg-slate-300 justify-start'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
          </button>
        </div>

        <nav className="space-y-1 flex-1">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = pathname === item.href
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={`flex items-center gap-2.5 px-2.5 py-2.5 rounded-lg text-[13px] font-semibold transition ${
                  isActive
                    ? 'bg-[#182238] dark:bg-[#EE6C4D]/15 text-white dark:text-[#EE6C4D] border border-transparent dark:border-[#EE6C4D]/40'
                    : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/10'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-[#EE6C4D]' : 'text-slate-500 dark:text-zinc-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            )
          })}
        </nav>
      </div>
    </div>
  )
}