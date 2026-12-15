import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

const DEFAULT_DOMAINS = {
  vidara: 'https://vidara.so',
  byse: 'https://byse.sx',
  lulu: 'https://lulustream.com',
}

function isSafePublicUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    if (!['http:', 'https:'].includes(parsed.protocol)) return false
    const host = parsed.hostname.toLowerCase()
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false
    }
    return true
  } catch {
    return false
  }
}

function extractFileCode(url) {
  if (!url) return ''
  const clean = url.trim().split('?')[0]
  const match = clean.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/)([a-zA-Z0-9_-]+)/i)
  if (match?.[1]) return match[1]
  const parts = clean.split('/').filter(Boolean)
  return parts[parts.length - 1] || ''
}

function cleanFilecode(val) {
  if (!val) return ''
  let s = String(val).trim().split('?')[0]
  const lastHttp = s.lastIndexOf('http')
  if (lastHttp > 0) s = s.slice(lastHttp)
  const match = s.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/)([a-zA-Z0-9_-]+)/i)
  if (match?.[1] && !match[1].startsWith('http')) return match[1]
  if (s.startsWith('http')) {
    const parts = s.split('/').filter(Boolean)
    return parts[parts.length - 1] || ''
  }
  return s
}

function extractReturnedFilecode(res) {
  if (!res) return ''
  if (typeof res.result === 'string' && res.result.length >= 5) return cleanFilecode(res.result)
  if (typeof res.data === 'string' && res.data.length >= 5) return cleanFilecode(res.data)

  const candidates = [
    Array.isArray(res.data) ? res.data[0] : res.data,
    Array.isArray(res.result) ? res.result[0] : res.result,
    Array.isArray(res.files) ? res.files[0] : res.files,
    res,
  ]

  for (const obj of candidates) {
    if (!obj || typeof obj !== 'object') continue
    const rawVal = obj.filecode || obj.file_code || obj.code || obj.video_code || obj.id || obj.link
    const cleaned = cleanFilecode(rawVal)
    if (cleaned && cleaned.length >= 5) return cleaned
  }
  return ''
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

function isLikelyStreamUrl(u) {
  if (!u || typeof u !== 'string' || !u.startsWith('http')) return false
  const lower = u.toLowerCase()
  if (/\.(jpg|jpeg|png|webp|gif|svg|css|js|woff|vtt|srt)(\?|$)/i.test(lower)) return false
  return /\.(mp4|m3u8|webm|mov|mkv)(\?|$)/i.test(lower) || lower.includes('/hls/') || lower.includes('master.m3u8')
}

async function tryExtractRawStreamUrl(activeUrl, sourceHostType, sourceApi) {
  const filecode = extractFileCode(activeUrl)
  if (!filecode) return ''

  // 1. Try Vidara stream & info endpoints
  if (sourceHostType === 'vidara') {
    if (sourceApi?.api_key) {
      try {
        const base = (sourceApi.base_url || 'https://api.vidara.so/v1').replace(/\/+$/, '')
        const infoRes = await fetch(
          `${base}/video/info?api_key=${encodeURIComponent(sourceApi.api_key)}&filecode=${encodeURIComponent(filecode)}`,
          { signal: AbortSignal.timeout(4000), cache: 'no-store' }
        ).then((r) => r.json())
        const info = infoRes?.data || (Array.isArray(infoRes?.result) ? infoRes.result[0] : infoRes?.result)
        const candidates = [info?.direct_url, info?.download_url, info?.mp4_url, info?.video_url, info?.stream_url, info?.file]
        const hit = candidates.find(isLikelyStreamUrl)
        if (hit) return hit
      } catch {
        // continue
      }
    }

    const origins = ['https://vidara.so']
    try {
      const origin = new URL(activeUrl).origin
      if (!origins.includes(origin)) origins.unshift(origin)
    } catch {
      // ignore
    }

    for (const origin of origins) {
      try {
        const streamRes = await fetch(`${origin}/api/stream`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0',
            Referer: activeUrl,
          },
          body: JSON.stringify({ filecode, device: 'web', codecs: [] }),
          signal: AbortSignal.timeout(4000),
          cache: 'no-store',
        }).then((r) => r.json())

        const sourceList = Array.isArray(streamRes?.sources) ? streamRes.sources : []
        const candidates = [
          streamRes?.url,
          streamRes?.stream_url,
          streamRes?.mp4,
          streamRes?.hls,
          streamRes?.file,
          ...sourceList.map((s) => s?.url || s?.file || s?.src),
        ]
        const hit = candidates.find((c) => typeof c === 'string' && c.startsWith('http'))
        if (hit) return hit
      } catch {
        // try next
      }
    }
  }

  // 2. Try Byse / Lulu info & direct endpoints
  if ((sourceHostType === 'byse' || sourceHostType === 'lulu') && sourceApi?.api_key) {
    const base = (sourceApi.base_url || 'https://api.byse.sx').replace(/\/+$/, '')
    for (const path of [
      `/file/direct?key=${encodeURIComponent(sourceApi.api_key)}&file_code=${encodeURIComponent(filecode)}`,
      `/file/info?key=${encodeURIComponent(sourceApi.api_key)}&file_code=${encodeURIComponent(filecode)}`,
    ]) {
      try {
        const res = await fetch(`${base}${path}`, {
          signal: AbortSignal.timeout(4000),
          cache: 'no-store',
        }).then((r) => r.json())
        const item = Array.isArray(res?.result) ? res.result[0] : res?.result
        const candidates = [
          item?.direct_link,
          item?.download_url,
          item?.file_url,
          item?.url,
          item?.mp4,
          res?.direct_link,
          res?.url,
        ]
        const hit = candidates.find(isLikelyStreamUrl)
        if (hit) return hit
      } catch {
        // continue
      }
    }
  }

  // 3. Fallback: try scraping raw .mp4 / .m3u8 from the active embed page HTML
  if (isSafePublicUrl(activeUrl)) {
    try {
      const html = await fetch(activeUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(4500),
        cache: 'no-store',
      }).then((r) => r.text())

      const mp4Match = html.match(/(https?:\/\/[^\s"'<>\\]+\.(?:mp4|m3u8)(?:\?[^\s"'<>\\]*)?)/i)
      if (mp4Match?.[1] && isLikelyStreamUrl(mp4Match[1])) {
        return mp4Match[1].replace(/&amp;/g, '&')
      }
    } catch {
      // blocked or unavailable
    }
  }

  return ''
}

async function pollUploadStatus(hostType, filecode, title, apiRow) {
  if (!apiRow?.api_key || !filecode) {
    return { success: false, ready: false, progress: 0, status: 'unknown', error: 'No active API' }
  }

  const base = apiRow.base_url.replace(/\/+$/, '')
  const key = apiRow.api_key.trim()

  if (hostType === 'vidara') {
    const [statusRes, infoRes] = await Promise.all([
      fetch(`${base}/video/status?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(4000),
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
      fetch(`${base}/video/info?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(4000),
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
    ])

    const enc = statusRes?.result?.encodings?.[0] || statusRes?.data?.encodings?.[0]
    const infoObj = infoRes?.data || (Array.isArray(infoRes?.result) ? infoRes.result[0] : infoRes?.result)
    const hasSize = Number(infoObj?.size || infoObj?.length || 0) > 0

    const progress = Number(enc?.progress_percentage ?? statusRes?.result?.progress ?? (hasSize ? 100 : 0))
    const statusText = enc?.status || statusRes?.result?.status || (hasSize ? 'ready' : 'processing')
    const ready =
      progress >= 100 ||
      ['completed', 'ready'].includes(String(statusText).toLowerCase()) ||
      (hasSize && (statusRes?.result?.encodings === null || statusRes?.data?.encodings === null))

    if (title && (hasSize || ready)) {
      await fetch(
        `${base}/video/rename?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}&title=${encodeURIComponent(title)}`,
        { cache: 'no-store' }
      ).catch(() => {})
    }

    return {
      success: true,
      progress: ready ? 100 : progress,
      status: statusText,
      ready,
    }
  }

  if (hostType === 'byse') {
    const [remRes, encRes, infoRes] = await Promise.all([
      fetch(`${base}/remote/status?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(4000),
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
      fetch(`${base}/encoding/status?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(4000),
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
      fetch(`${base}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(4000),
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
    ])

    const remOk = remRes?.status === 200
    const encOk = encRes?.status === 200
    const infoOk = infoRes?.status === 200

    const remItem = remOk ? (Array.isArray(remRes?.result) ? remRes.result[0] : remRes?.result) : null
    const encItem = encOk ? (Array.isArray(encRes?.result) ? encRes.result[0] : encRes?.result) : null
    const infoItem = infoOk ? (Array.isArray(infoRes?.result) ? infoRes.result[0] : infoRes?.result) : null

    const fileLength = Number(infoItem?.file_length || infoItem?.length || infoItem?.file_size || 0)
    const fileExists = Boolean(infoItem && fileLength > 0)

    const remStatus = String(remItem?.status || '').toLowerCase()
    const encStatus = String(encItem?.status || '').toLowerCase()
    const failed = remStatus === 'error' || remStatus === 'failed'

    const progress = Number(
      (encOk && encItem?.progress) ||
      (remOk && remItem?.progress) ||
      (fileExists ? 100 : 0)
    )

    const statusText =
      (encOk && encItem?.status && encStatus !== 'error' ? encItem.status : '') ||
      (remOk && remItem?.status ? remItem.status : '') ||
      (fileExists ? 'ready' : 'downloading')

    const ready =
      fileExists ||
      ['finished', 'completed', 'ready'].includes(encStatus) ||
      ['finished', 'completed'].includes(remStatus)

    if (title && (fileExists || ready)) {
      await fetch(
        `${base}/file/edit?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&file_title=${encodeURIComponent(title)}&title=${encodeURIComponent(title)}`,
        { cache: 'no-store' }
      ).catch(() => {})
    }

    return {
      success: true,
      progress: ready ? 100 : progress,
      status: statusText,
      ready,
      failed,
      error: failed ? (remItem?.error || remItem?.msg || 'Remote upload failed on BYSE') : undefined,
    }
  }

  // LuluStream
  const encRes = await fetch(
    `${base}/file/encodings?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`,
    { signal: AbortSignal.timeout(4000), cache: 'no-store' }
  )
    .then((r) => r.json())
    .catch(() => null)

  const encItem = Array.isArray(encRes?.result) ? encRes.result[0] : encRes?.result
  const progress = Number(encItem?.progress || 0)
  const statusText = encItem?.status || 'processing'
  const ready = progress >= 100 || String(statusText).toLowerCase() === 'completed'

  return {
    success: true,
    progress: ready ? 100 : progress,
    status: statusText,
    ready,
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)

    // Upload progress polling mode
    if (searchParams.get('checkUpload') === '1') {
      const hostType = (searchParams.get('hostType') || '').toLowerCase().trim()
      const filecode = (searchParams.get('filecode') || '').trim()
      const title = (searchParams.get('title') || '').trim()

      const { data: apiRow } = await supabase
        .from('host_apis')
        .select('host_type, api_key, base_url, is_active')
        .eq('host_type', hostType)
        .eq('is_active', true)
        .limit(1)
        .maybeSingle()

      const statusData = await pollUploadStatus(hostType, filecode, title, apiRow)
      return NextResponse.json(statusData)
    }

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

export async function POST(request) {
  try {
    const body = await request.json()
    const {
      videoId,
      currentVideoUrl = '',
      activeUrl = '',
      sourceHostType = '',
      targetHostType = '',
      manualRawUrl = '',
      title = '',
    } = body

    const cleanTarget = String(targetHostType || '').toLowerCase().trim()
    const cleanSource = String(sourceHostType || '').toLowerCase().trim()

    if (!['vidara', 'byse', 'lulu'].includes(cleanTarget)) {
      return NextResponse.json({ error: 'Invalid target host.' }, { status: 400 })
    }

    const [domainsRes, apisRes] = await Promise.all([
      supabase.from('host_domains').select('domain, host_type, is_active'),
      supabase.from('host_apis').select('host_type, api_key, base_url, is_active'),
    ])

    const knownHostnames = {}
    const activeDomainsByType = {}
    for (const row of domainsRes.data || []) {
      const t = (row.host_type || '').toLowerCase()
      const dom = (row.domain || '').trim().replace(/\/+$/, '')
      if (!dom) continue
      try {
        const host = new URL(dom).hostname.toLowerCase()
        knownHostnames[host] = t
        if (row.is_active) activeDomainsByType[t] = dom
      } catch {
        // ignore
      }
    }

    const apiByType = {}
    for (const api of apisRes.data || []) {
      const t = (api.host_type || '').toLowerCase()
      if (api.is_active && !apiByType[t]) apiByType[t] = api
    }

    const targetApi = apiByType[cleanTarget]
    if (!targetApi?.api_key) {
      return NextResponse.json(
        { error: `No active ${cleanTarget.toUpperCase()} API found in API Credentials.` },
        { status: 404 }
      )
    }

    let rawMediaUrl = String(manualRawUrl || '').trim()
    let usedMethod = 'manual'

    if (rawMediaUrl) {
      if (!isSafePublicUrl(rawMediaUrl)) {
        return NextResponse.json({ error: 'Invalid or unsafe direct raw URL.' }, { status: 400 })
      }
    } else {
      usedMethod = 'auto'
      if (!activeUrl) {
        return NextResponse.json(
          { needsManual: true, error: 'No active source URL found. Paste a direct raw link below.' },
          { status: 422 }
        )
      }
      rawMediaUrl = await tryExtractRawStreamUrl(activeUrl, cleanSource, apiByType[cleanSource])
      if (!rawMediaUrl) {
        return NextResponse.json(
          {
            needsManual: true,
            error: `Could not auto-extract raw link from ${cleanSource.toUpperCase()} embed. Paste the direct MP4/M3U8 link (e.g. from 1DM) below.`,
          },
          { status: 422 }
        )
      }
    }

    // Remote upload rawMediaUrl -> cleanTarget
    const baseUrl = targetApi.base_url.replace(/\/+$/, '')
    const key = targetApi.api_key.trim()
    let uploadRes = null
    let newFilecode = ''

    if (cleanTarget === 'vidara') {
      const endpoint = `${baseUrl}/upload/url?api_key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      newFilecode = extractReturnedFilecode(uploadRes)

      if (newFilecode && title.trim()) {
        await fetch(
          `${baseUrl}/video/rename?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(newFilecode)}&title=${encodeURIComponent(title.trim())}`,
          { cache: 'no-store' }
        ).catch(() => {})
      }
    } else if (cleanTarget === 'byse') {
      const endpoint = `${baseUrl}/remote/add?key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      newFilecode = extractReturnedFilecode(uploadRes)

      if (newFilecode && title.trim()) {
        await fetch(
          `${baseUrl}/file/edit?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(newFilecode)}&file_title=${encodeURIComponent(title.trim())}&title=${encodeURIComponent(title.trim())}`,
          { cache: 'no-store' }
        ).catch(() => {})
      }
    } else {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      newFilecode = extractReturnedFilecode(uploadRes)
    }

    if (!newFilecode) {
      return NextResponse.json(
        {
          needsManual: usedMethod === 'auto',
          error:
            uploadRes?.msg && uploadRes.msg !== 'OK'
              ? uploadRes.msg
              : uploadRes?.message || uploadRes?.error || `${cleanTarget.toUpperCase()} did not accept that raw URL.`,
        },
        { status: 400 }
      )
    }

    const embedDomain = (activeDomainsByType[cleanTarget] || DEFAULT_DOMAINS[cleanTarget]).replace(/\/+$/, '')
    const newEmbedUrl = `${embedDomain}/e/${newFilecode}`

    // Replace dead URL or append missing mirror (keeping Server 1 = Vidara, Server 2 = Byse)
    const existingUrls = String(currentVideoUrl || '')
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean)

    let replaced = false
    const mergedUrls = existingUrls.map((u) => {
      const t = detectHostType(u, knownHostnames)
      if (!replaced && t === cleanTarget) {
        replaced = true
        return newEmbedUrl
      }
      return u
    })

    if (!replaced) {
      if (cleanTarget === 'vidara') mergedUrls.unshift(newEmbedUrl)
      else mergedUrls.push(newEmbedUrl)
    }

    const updatedVideoUrl = mergedUrls.join(',')

    if (videoId) {
      const { error: dbErr } = await supabase
        .from('videos')
        .update({ video_url: updatedVideoUrl })
        .eq('id', videoId)
      if (dbErr) throw dbErr
    }

    return NextResponse.json({
      success: true,
      usedMethod,
      targetHostType: cleanTarget,
      filecode: newFilecode,
      newEmbedUrl,
      updatedVideoUrl,
    })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}