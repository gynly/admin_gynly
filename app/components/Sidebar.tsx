'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { X, LayoutGrid, KeyRound, PlusSquare, Zap, HardDrive } from 'lucide-react'

interface SidebarProps {
  isOpen: boolean
  onClose: () => void
}

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const pathname = usePathname()
  
  if (!isOpen) return null
  
  const navItems = [
    { href: '/', label: 'Uploaded Videos', icon: LayoutGrid },
    { href: '/api-manager', label: 'API Credentials', icon: KeyRound },
    { href: '/add', label: 'Add / Import Videos', icon: PlusSquare },
    { href: '/remote-inject', label: 'Remote Inject', icon: Zap },
    { href: '/remote-hosts', label: 'Remote Hosts', icon: HardDrive },
  ]
  
  return (
    <div className="fixed inset-0 z-50 flex justify-end select-none">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Slim Slide-out Drawer */}
      <div className="relative w-56 max-w-[75vw] bg-white h-full shadow-2xl p-4 flex flex-col z-10">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
          <div className="flex items-center gap-1.5">
            <span className="text-lg font-black tracking-tight">
              <span className="text-[#182238]">GAY</span>
              <span className="text-[#EE6C4D]">Nly</span>
            </span>
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
              ADMIN
            </span>
          </div>
          <button
            onClick={onClose}
            type="button"
            aria-label="Close Menu"
            className="p-1 rounded-md text-slate-500 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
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
                    ? 'bg-[#182238] text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#EE6C4D]' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </Link>
            )
          })}
        </nav>
      </div>
    </div>
  )
}