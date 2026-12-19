'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

interface SidebarProps {
  isOpen: boolean
  onClose: () => void
}

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const pathname = usePathname()
  
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('locked')
    } else {
      document.body.classList.remove('locked')
    }
    
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose()
    }
    
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.classList.remove('locked')
    }
  }, [isOpen, onClose])
  
  return (
    <>
      <div
        className={`overlay ${isOpen ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden={!isOpen}
      />

      <aside
        className={`sidebar select-none ${isOpen ? 'open' : ''}`}
        aria-hidden={!isOpen}
      >
        <div className="sidebar-head">
          <Link href="/" onClick={onClose} className="flex items-center gap-1.5 no-underline">
            <span className="logo">GAYNly</span>
            <span
              className="font-orbitron text-[8px] font-bold uppercase px-1.5 py-[1px] rounded"
              style={{
                background: 'rgba(255, 62, 200, 0.14)',
                border: '1px solid rgba(255, 62, 200, 0.45)',
                color: 'var(--pink)',
              }}
            >
              ADMIN
            </span>
          </Link>
          <button
            onClick={onClose}
            type="button"
            aria-label="Close Menu"
            className="sidebar-close"
          >
            ✕
          </button>
        </div>

        <nav className="side-nav">
          <div className="label">Content</div>

          <Link
            href="/"
            onClick={onClose}
            className={pathname === '/' ? 'active' : ''}
          >
            <span className="ic">◆</span>
            <span>Uploaded Videos</span>
          </Link>

          <Link
            href="/add"
            onClick={onClose}
            className={pathname === '/add' ? 'active' : ''}
          >
            <span className="ic">›</span>
            <span>Add / Import Videos</span>
          </Link>

          <Link
            href="/remote-inject"
            onClick={onClose}
            className={pathname === '/remote-inject' ? 'active' : ''}
          >
            <span className="ic">›</span>
            <span>Remote Inject</span>
          </Link>

          <div className="div" />

          <div className="label">Hosts &amp; Config</div>

          <Link
            href="/api-manager"
            onClick={onClose}
            className={pathname === '/api-manager' ? 'active' : ''}
          >
            <span className="ic">›</span>
            <span>API Credentials</span>
          </Link>

          <Link
            href="/remote-hosts"
            onClick={onClose}
            className={pathname === '/remote-hosts' ? 'active' : ''}
          >
            <span className="ic">›</span>
            <span>Remote Hosts</span>
          </Link>

          <Link
            href="/reconcile"
            onClick={onClose}
            className={pathname === '/reconcile' ? 'active' : ''}
          >
            <span className="ic">›</span>
            <span>Reconcile Hosts</span>
          </Link>
        </nav>

        <div className="sidebar-foot">
          GAYNly Admin • Control Panel
        </div>
      </aside>
    </>
  )
}