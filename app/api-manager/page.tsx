'use client'

import { useState, useEffect } from 'react'
import TopBar from '@/app/components/TopBar'
import Sidebar from '@/app/components/Sidebar'
import {
  KeyRound,
  Plus,
  Trash2,
  Globe,
  CheckCircle2,
  Circle,
  Copy,
  Check,
  Loader2,
  Eye,
  EyeOff,
} from 'lucide-react'

interface HostApiItem {
  id: number
  label: string
  host_type: string
  api_key: string
  base_url: string
  client_id?: string | null
  is_active: boolean
  created_at: string
}

interface HostDomainItem {
  id: number
  domain: string
  host_type: string
  is_active: boolean
  created_at: string
}

const HOST_PRESETS: Record<string, { name: string; baseUrl: string; defaultDomain?: string }> = {
  vidara: { name: 'Vidara', baseUrl: 'https://api.vidara.so/v1', defaultDomain: 'https://vidara.so' },
  byse: { name: 'Byse', baseUrl: 'https://api.byse.sx', defaultDomain: 'https://byse.sx' },
  lulu: { name: 'LuluStream', baseUrl: 'https://api.lulustream.com/api', defaultDomain: 'https://lulustream.com' },
  voe: { name: 'VOE', baseUrl: 'https://voe.sx/api', defaultDomain: 'https://voe.sx' },
  dood: { name: 'DoodStream', baseUrl: 'https://doodapi.co/api', defaultDomain: 'https://dood.to' },
  myvidster: { name: 'MyVidster', baseUrl: 'https://www.myvidster.com/api/v1.php' },
}

export default function ApiManagerPage() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeTab, setActiveTab] = useState<'apis' | 'domains'>('apis')

  const [apis, setApis] = useState<HostApiItem[]>([])
  const [domains, setDomains] = useState<HostDomainItem[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Add API Form
  const [hostType, setHostType] = useState('vidara')
  const [customHostType, setCustomHostType] = useState('')
  const [label, setLabel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState(HOST_PRESETS.vidara.baseUrl)
  const [clientId, setClientId] = useState('')

  // Add Domain Form
  const [domainHostType, setDomainHostType] = useState('vidara')
  const [customDomainHostType, setCustomDomainHostType] = useState('')
  const [domainInput, setDomainInput] = useState('')

  // UI helpers
  const [revealedIds, setRevealedIds] = useState<number[]>([])
  const [copiedId, setCopiedId] = useState<number | null>(null)

  const loadAll = async () => {
    setLoading(true)
    try {
      const [apiRes, domRes] = await Promise.all([
        fetch('/api/host-apis'),
        fetch('/api/host-domains'),
      ])
      if (apiRes.ok) {
        const d = await apiRes.json()
        if (Array.isArray(d)) setApis(d)
      }
      if (domRes.ok) {
        const d = await domRes.json()
        if (Array.isArray(d)) setDomains(d)
      }
    } catch (e) {
      console.error('Load API Manager Error:', e)
    }
    setLoading(false)
  }

  useEffect(() => {
    loadAll()
  }, [])

  const handleHostTypeChange = (type: string) => {
    setHostType(type)
    if (type === 'custom') {
      setBaseUrl('')
    } else {
      setBaseUrl(HOST_PRESETS[type]?.baseUrl || '')
    }
  }

  const handleAddApi = async (e: React.FormEvent) => {
    e.preventDefault()
    const resolvedHostType =
      hostType === 'custom'
        ? customHostType.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')
        : hostType

    if (!resolvedHostType) {
      setErrorMsg('Please enter a custom host slug (e.g. filemoon, streamtape).')
      return
    }
    if (!label.trim() || !apiKey.trim()) return

    setSaving(true)
    setErrorMsg(null)

    try {
      const res = await fetch('/api/host-apis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label,
          host_type: resolvedHostType,
          api_key: apiKey,
          base_url: baseUrl,
          client_id: resolvedHostType === 'myvidster' ? clientId : '',
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to add API')

      setLabel('')
      setApiKey('')
      setClientId('')
      setCustomHostType('')
      await loadAll()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save')
    }
    setSaving(false)
  }

  const handleToggleApi = async (item: HostApiItem) => {
    await fetch('/api/host-apis', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id, is_active: !item.is_active }),
    })
    loadAll()
  }

  const handleDeleteApi = async (id: number) => {
    if (!confirm('Delete this API credential?')) return
    await fetch(`/api/host-apis?id=${id}`, { method: 'DELETE' })
    loadAll()
  }

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault()
    const resolvedDomainHostType =
      domainHostType === 'custom'
        ? customDomainHostType.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')
        : domainHostType

    if (!resolvedDomainHostType) {
      setErrorMsg('Please enter a custom host slug for this domain.')
      return
    }
    if (!domainInput.trim()) return

    setSaving(true)
    setErrorMsg(null)

    try {
      const res = await fetch('/api/host-domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: domainInput,
          host_type: resolvedDomainHostType,
          is_active: true,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to add domain')

      setDomainInput('')
      setCustomDomainHostType('')
      await loadAll()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save domain')
    }
    setSaving(false)
  }

  const handleActivateDomain = async (item: HostDomainItem) => {
    await fetch('/api/host-domains', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id, host_type: item.host_type }),
    })
    loadAll()
  }

  const handleDeleteDomain = async (id: number) => {
    if (!confirm('Delete this domain?')) return
    await fetch(`/api/host-domains?id=${id}`, { method: 'DELETE' })
    loadAll()
  }

  const toggleReveal = (id: number) => {
    setRevealedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const copyKey = (id: number, key: string) => {
    navigator.clipboard.writeText(key)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 1500)
  }

  const customSavedHostTypes = Array.from(
    new Set(
      apis
        .map((a) => a.host_type.toLowerCase())
        .filter((t) => !HOST_PRESETS[t] && t !== 'myvidster')
    )
  )

  const filteredApis = apis.filter(
    (a) =>
      !searchQuery ||
      a.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.host_type.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const filteredDomains = domains.filter(
    (d) =>
      !searchQuery ||
      d.domain.toLowerCase().includes(searchQuery.toLowerCase()) ||
      d.host_type.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const inputStyle = {
    background: 'var(--bg)',
    border: '1px solid var(--line)',
    color: 'var(--ink)',
  }

  return (
    <div className="min-h-screen flex flex-col pb-12">
      <TopBar
        onOpenMenu={() => setIsMenuOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      <div className="hero">
        <div className="eyebrow">// HOST CONFIGURATION</div>
        <h1>API Credentials &amp; Domains</h1>
        <p>Manage Vidara, Byse, LuluStream, VOE, DoodStream, Custom Hosts &amp; MyVidster.</p>
        <div className="grid-floor" />
      </div>

      <main className="max-w-4xl w-full mx-auto px-3 sm:px-6 py-4 flex-1">
        {/* Sub-Tabs */}
        <div
          className="grid grid-cols-2 p-1 rounded-xl gap-1 mb-5 max-w-sm"
          style={{ background: 'var(--bg2)', border: '1px solid var(--line)' }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('apis')}
            className="py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
            style={
              activeTab === 'apis'
                ? {
                    background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                    color: '#0d0221',
                  }
                : { color: 'var(--sub)' }
            }
          >
            <KeyRound className="w-3.5 h-3.5" />
            Host APIs ({apis.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('domains')}
            className="py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
            style={
              activeTab === 'domains'
                ? {
                    background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                    color: '#0d0221',
                  }
                : { color: 'var(--sub)' }
            }
          >
            <Globe className="w-3.5 h-3.5" />
            Embed Domains ({domains.length})
          </button>
        </div>

        {errorMsg && (
          <div
            className="mb-4 p-3 rounded-xl text-xs font-medium"
            style={{
              background: 'rgba(255, 62, 200, 0.12)',
              border: '1px solid var(--pink)',
              color: 'var(--pink)',
            }}
          >
            {errorMsg}
          </div>
        )}

        {activeTab === 'apis' ? (
          <div className="space-y-6">
            {/* Add API Form */}
            <form
              onSubmit={handleAddApi}
              className="rounded-2xl p-4 space-y-3"
              style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
            >
              <h2
                className="font-orbitron text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--cyan)' }}
              >
                // Add New API Credential
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                    Host Provider
                  </label>
                  <select
                    value={hostType}
                    onChange={(e) => handleHostTypeChange(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:border-[var(--cyan)]"
                    style={inputStyle}
                  >
                    <option value="vidara">Vidara (api.vidara.so)</option>
                    <option value="byse">Byse (api.byse.sx)</option>
                    <option value="lulu">LuluStream (api.lulustream.com)</option>
                    <option value="voe">VOE (voe.sx/api)</option>
                    <option value="dood">DoodStream (doodapi.co/api)</option>
                    <option value="myvidster">MyVidster (Auto-Bookmark)</option>
                    <option value="custom">+ Add Custom Host</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                    Account Label
                  </label>
                  <input
                    type="text"
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. VOE 01 / DOOD 01 / Vidara 01"
                    className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--cyan)]"
                    style={inputStyle}
                  />
                </div>
              </div>

              {hostType === 'custom' && (
                <div>
                  <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                    Custom Host Key / Slug (lowercase, no spaces)
                  </label>
                  <input
                    type="text"
                    required
                    value={customHostType}
                    onChange={(e) => setCustomHostType(e.target.value)}
                    placeholder="e.g. filemoon, streamtape, mixdrop"
                    className="w-full rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                    style={inputStyle}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                    {hostType === 'myvidster' ? 'MyVidster API Token' : 'API Key'}
                  </label>
                  <input
                    type="text"
                    required
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Paste your API key / token..."
                    className="w-full rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                    style={inputStyle}
                  />
                </div>

                {hostType === 'myvidster' ? (
                  <div>
                    <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                      MyVidster User ID
                    </label>
                    <input
                      type="text"
                      required
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      placeholder="e.g. 1234567"
                      className="w-full rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                      style={inputStyle}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--sub)' }}>
                      Base API URL
                    </label>
                    <input
                      type="text"
                      required
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://voe.sx/api or custom host /api"
                      className="w-full rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                      style={inputStyle}
                    />
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl hover:brightness-110 disabled:opacity-50 font-orbitron text-[11px] font-bold transition cursor-pointer"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Save API Credential
              </button>
            </form>

            {/* Saved APIs List */}
            {loading ? (
              <div className="space-y-2.5">
                {[...Array(3)].map((_, i) => (
                  <div
                    key={i}
                    className="h-20 rounded-xl animate-pulse"
                    style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
                  />
                ))}
              </div>
            ) : filteredApis.length === 0 ? (
              <div
                className="text-center py-12 rounded-2xl text-xs"
                style={{
                  border: '1px dashed var(--line)',
                  color: 'var(--sub)',
                }}
              >
                No API credentials saved yet. Add one above!
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredApis.map((item) => {
                  const isRevealed = revealedIds.includes(item.id)
                  const maskedKey =
                    item.api_key.length > 8
                      ? `${'•'.repeat(10)}${item.api_key.slice(-4)}`
                      : '••••••••'

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition hover:border-[var(--cyan)]"
                      style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className="font-orbitron text-[9px] font-bold uppercase px-2 py-0.5 rounded"
                            style={{
                              background: 'var(--bg)',
                              border: '1px solid var(--line)',
                              color: 'var(--cyan)',
                            }}
                          >
                            {item.host_type}
                          </span>
                          <h3 className="text-sm font-bold truncate" style={{ color: 'var(--ink)' }}>
                            {item.label}
                          </h3>
                          {item.client_id && (
                            <span className="text-[11px] font-mono" style={{ color: 'var(--sub)' }}>
                              ID: {item.client_id}
                            </span>
                          )}
                        </div>

                        <div
                          className="flex items-center gap-2 mt-1.5 text-xs font-mono"
                          style={{ color: 'var(--sub)' }}
                        >
                          <span className="truncate">
                            {isRevealed ? item.api_key : maskedKey}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleReveal(item.id)}
                            className="hover:text-[var(--cyan)] cursor-pointer"
                            title={isRevealed ? 'Hide key' : 'Show key'}
                          >
                            {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyKey(item.id, item.api_key)}
                            className="hover:text-[var(--cyan)] cursor-pointer"
                            title="Copy key"
                          >
                            {copiedId === item.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        <p className="text-[10px] font-mono truncate mt-0.5" style={{ color: 'var(--sub)', opacity: 0.75 }}>
                          {item.base_url}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleApi(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer"
                          style={
                            item.is_active
                              ? {
                                  background: 'rgba(16, 185, 129, 0.14)',
                                  borderColor: 'rgba(16, 185, 129, 0.45)',
                                  color: '#6ee7b7',
                                }
                              : {
                                  background: 'var(--bg)',
                                  borderColor: 'var(--line)',
                                  color: 'var(--sub)',
                                }
                          }
                        >
                          {item.is_active ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <Circle className="w-3.5 h-3.5" />
                          )}
                          {item.is_active ? 'Active' : 'Inactive'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteApi(item.id)}
                          className="p-2 rounded-lg transition cursor-pointer"
                          style={{
                            background: 'rgba(239, 68, 68, 0.16)',
                            border: '1px solid rgba(239, 68, 68, 0.45)',
                            color: '#fca5a5',
                          }}
                          title="Delete API"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Add Embed Domain Form */}
            <form
              onSubmit={handleAddDomain}
              className="rounded-2xl p-4 space-y-3"
              style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
            >
              <h2
                className="font-orbitron text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--cyan)' }}
              >
                // Add Active Embed Domain
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--sub)' }}>
                Used when generating embed links (e.g.{' '}
                <code className="px-1 rounded" style={{ background: 'var(--bg)', color: 'var(--cyan)' }}>
                  https://vidara.so
                </code>
                ,{' '}
                <code className="px-1 rounded" style={{ background: 'var(--bg)', color: 'var(--cyan)' }}>
                  https://voe.sx
                </code>
                ,{' '}
                <code className="px-1 rounded" style={{ background: 'var(--bg)', color: 'var(--cyan)' }}>
                  https://dood.to
                </code>
                ).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={domainHostType}
                  onChange={(e) => setDomainHostType(e.target.value)}
                  className="rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                >
                  <option value="vidara">Vidara</option>
                  <option value="byse">Byse</option>
                  <option value="lulu">LuluStream</option>
                  <option value="voe">VOE</option>
                  <option value="dood">DoodStream</option>
                  {customSavedHostTypes.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch.toUpperCase()}
                    </option>
                  ))}
                  <option value="custom">+ Custom Host</option>
                </select>

                <input
                  type="text"
                  required
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder={HOST_PRESETS[domainHostType]?.defaultDomain || 'https://...'}
                  className="sm:col-span-2 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                  style={inputStyle}
                />
              </div>

              {domainHostType === 'custom' && (
                <div>
                  <input
                    type="text"
                    required
                    value={customDomainHostType}
                    onChange={(e) => setCustomDomainHostType(e.target.value)}
                    placeholder="Custom Host Key / Slug (e.g. filemoon)"
                    className="w-full rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--cyan)]"
                    style={inputStyle}
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl hover:brightness-110 disabled:opacity-50 font-orbitron text-[11px] font-bold transition cursor-pointer"
                style={{
                  background: 'linear-gradient(90deg, var(--cyan), var(--pink))',
                  color: '#0d0221',
                }}
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Add &amp; Set Active
              </button>
            </form>

            {/* Saved Domains List */}
            {filteredDomains.length === 0 ? (
              <div
                className="text-center py-12 rounded-2xl text-xs"
                style={{ border: '1px dashed var(--line)', color: 'var(--sub)' }}
              >
                No custom embed domains added yet (defaults: vidara.so, byse.sx, lulustream.com, voe.sx, dood.to).
              </div>
            ) : (
              <div className="space-y-2">
                {filteredDomains.map((dom) => (
                  <div
                    key={dom.id}
                    className="rounded-xl p-3.5 flex items-center justify-between gap-3 transition hover:border-[var(--cyan)]"
                    style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="font-orbitron text-[9px] font-bold uppercase px-2 py-0.5 rounded"
                          style={{
                            background: 'var(--bg)',
                            border: '1px solid var(--line)',
                            color: 'var(--cyan)',
                          }}
                        >
                          {dom.host_type}
                        </span>
                        <span className="text-xs sm:text-sm font-mono font-semibold truncate" style={{ color: 'var(--ink)' }}>
                          {dom.domain}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleActivateDomain(dom)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer"
                        style={
                          dom.is_active
                            ? {
                                background: 'rgba(16, 185, 129, 0.14)',
                                borderColor: 'rgba(16, 185, 129, 0.45)',
                                color: '#6ee7b7',
                              }
                            : {
                                background: 'var(--bg)',
                                borderColor: 'var(--line)',
                                color: 'var(--sub)',
                              }
                        }
                      >
                        {dom.is_active ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <Circle className="w-3.5 h-3.5" />
                        )}
                        {dom.is_active ? 'Active' : 'Set Active'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteDomain(dom.id)}
                        className="p-2 rounded-lg transition cursor-pointer"
                        style={{
                          background: 'rgba(239, 68, 68, 0.16)',
                          border: '1px solid rgba(239, 68, 68, 0.45)',
                          color: '#fca5a5',
                        }}
                        title="Delete Domain"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  )
}