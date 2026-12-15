import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

function extractFileCode(url) {
  if (!url) return ''
  const clean = url.trim().split('?')[0]
  const match = clean.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/)([a-zA-Z0-9_-]+)/i)
  if (match?.[1]) return match[1]
  const parts = clean.split('/').filter(Boolean)
  return parts[parts.length - 1] || ''
}

function detectHostType(url, knownHostnames) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    if (knownHostnames[host]) return knownHostnames[host]
    if (host.includes('vidara')) return 'vidara'
    if (host.includes('byse')) return 'byse'
    if (host.includes('lulu')) return 'lulu'
  } catch {
    // ignore
  }
  return 'unknown'
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const rawUrls = searchParams.get('urls') || ''
    const urlList = rawUrls
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean)

    if (urlList.length === 0) {
      return NextResponse.json({ servers: [] })
    }

    const [domainsRes, apisRes] = await Promise.all([
      supabase.from('host_domains').select('domain, host_type'),
      supabase.from('host_apis').select('host_type, api_key, base_url, is_active'),
    ])

    const knownHostnames = {}
    for (const row of domainsRes.data || []) {
      try {
        const host = new URL((row.domain || '').trim()).hostname.toLowerCase()
        knownHostnames[host] = (row.host_type || '').toLowerCase()
      } catch {
        // ignore
      }
    }

    const apiByType = {}
    for (const api of apisRes.data || []) {
      const t = (api.host_type || '').toLowerCase()
      if (api.is_active && !apiByType[t]) apiByType[t] = api
    }

    const servers = await Promise.all(
      urlList.map(async (url) => {
        const hostType = detectHostType(url, knownHostnames)
        const filecode = extractFileCode(url)
        const apiRow = apiByType[hostType]

        if (!filecode || !apiRow?.api_key) {
          return {
            url,
            hostType,
            filecode,
            active: null,
            statusText: !apiRow ? 'No active API' : 'Invalid URL',
          }
        }

        try {
          if (hostType === 'vidara') {
            const base = (apiRow.base_url || 'https://api.vidara.so/v1').replace(/\/+$/, '')
            const res = await fetch(
              `${base}/video/info?api_key=${encodeURIComponent(apiRow.api_key)}&filecode=${encodeURIComponent(filecode)}`,
              { signal: AbortSignal.timeout(4000), cache: 'no-store' }
            ).then((r) => r.json())

            const info = res?.data || (Array.isArray(res?.result) ? res.result[0] : res?.result)
            const isActive = Boolean(
              info &&
              (info.filecode || info.title || Number(info.size || info.length || 0) > 0) &&
              res?.status !== 404
            )
            return {
              url,
              hostType,
              filecode,
              active: isActive,
              statusText: isActive ? 'Active' : 'Inactive',
            }
          }

          if (hostType === 'byse' || hostType === 'lulu') {
            const base = (apiRow.base_url || 'https://api.byse.sx').replace(/\/+$/, '')
            const res = await fetch(
              `${base}/file/info?key=${encodeURIComponent(apiRow.api_key)}&file_code=${encodeURIComponent(filecode)}`,
              { signal: AbortSignal.timeout(4000), cache: 'no-store' }
            ).then((r) => r.json())

            const info = Array.isArray(res?.result) ? res.result[0] : res?.result
            const isActive = Boolean(
              res?.status === 200 &&
              info &&
              (info.file_code || info.file_title || Number(info.file_length || info.file_size || 0) > 0)
            )
            return {
              url,
              hostType,
              filecode,
              active: isActive,
              statusText: isActive ? 'Active' : 'Inactive',
            }
          }
        } catch {
          return {
            url,
            hostType,
            filecode,
            active: false,
            statusText: 'Unreachable',
          }
        }

        return {
          url,
          hostType,
          filecode,
          active: null,
          statusText: 'Unknown host',
        }
      })
    )

    return NextResponse.json({ servers })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST() {
  // TODO: Implement GitHub Actions workflow trigger for Byse raw link extraction -> Vidara remote upload
  // 1. Extract raw video stream URL from Byse inside GitHub Actions runner
  // 2. Remote upload raw URL to Vidara via /upload/url
  // 3. Get new Vidara filecode/embed URL and update Supabase videos.video_url
  return NextResponse.json({
    success: false,
    workingOn: true,
    message: 'Working on it! Re-upload to Vidara is not implemented yet.',
  })
}