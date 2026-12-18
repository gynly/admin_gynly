import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

const statusCache = globalThis.__adminStatusCache || (globalThis.__adminStatusCache = new Map())
const STATUS_CACHE_TTL_MS = 5 * 60 * 1000

const DEFAULT_DOMAINS = {
  vidara: 'https://vidara.so',
  byse: 'https://byse.sx',
  lulu: 'https://lulustream.com',
  voe: 'https://voe.sx',
  dood: 'https://dood.to',
}

function deriveFallbackDomain(hostType, baseUrl = '') {
  if (DEFAULT_DOMAINS[hostType]) return DEFAULT_DOMAINS[hostType]
  if (baseUrl) {
    try {
      const parsed = new URL(baseUrl)
      const rootHost = parsed.hostname.replace(/^api\./i, '')
      if (rootHost) return `${parsed.protocol}//${rootHost}`
    } catch {
      // ignore
    }
  }
  return `https://${hostType}.com`
}

function isTransferCode(code) {
  return /^ru[a-z0-9_-]+$/i.test(String(code || '').trim())
}

function unwrapItem(res, preferredCode = '') {
  if (!res || typeof res !== 'object') return null
  if (Array.isArray(res)) return res[0] || null

  const raw = res.result ?? res.data ?? res.file ?? res.files ?? res.videos
  if (Array.isArray(raw)) return raw[0] || null
  if (raw && typeof raw === 'object') {
    if (preferredCode && raw[preferredCode] && typeof raw[preferredCode] === 'object') {
      return raw[preferredCode]
    }
    return raw
  }
  return res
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

function extractFileCodeCandidates(url) {
  if (!url) return []
  const clean = String(url).trim().split('?')[0]
  const afterPrefix = clean.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/|\/embed\/)([^?#]+)/i)
  if (afterPrefix?.[1]) {
    const segs = afterPrefix[1].split('/').map((s) => s.trim()).filter(Boolean)
    if (segs.length > 0) return Array.from(new Set(segs))
  }
  const parts = clean.split('/').filter(Boolean)
  if (parts.length > 0) {
    return Array.from(new Set([parts[parts.length - 1], ...parts.slice(-2)]))
  }
  return []
}

function cleanFilecode(val) {
  if (!val) return ''
  let s = String(val).trim().split('?')[0]
  const lastHttp = s.lastIndexOf('http')
  if (lastHttp > 0) s = s.slice(lastHttp)
  const match = s.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/|\/embed\/)([a-zA-Z0-9_-]+)/i)
  if (match?.[1] && !match[1].startsWith('http')) return match[1]
  if (s.startsWith('http')) {
    const parts = s.split('/').filter(Boolean)
    return parts[parts.length - 1] || ''
  }
  return s
}

function extractReturnedFilecode(res, excludeNumericId = false) {
  if (!res) return ''
  if (typeof res.result === 'string' && res.result.length >= 5) return cleanFilecode(res.result)
  if (typeof res.data === 'string' && res.data.length >= 5) return cleanFilecode(res.data)

  const candidates = [
    Array.isArray(res.data) ? res.data[0] : res.data,
    Array.isArray(res.result) ? res.result[0] : res.result,
    Array.isArray(res.file) ? res.file[0] : res.file,
    Array.isArray(res.files) ? res.files[0] : res.files,
    Array.isArray(res.videos) ? res.videos[0] : res.videos,
    res,
  ]

  for (const obj of candidates) {
    if (!obj || typeof obj !== 'object') continue
    const rawVal =
      obj.final_file_code ||
      obj.filecode ||
      obj.file_code ||
      obj.code ||
      obj.video_code ||
      obj.protected_embed ||
      obj.embed_url ||
      obj.link ||
      (excludeNumericId ? '' : obj.id)
    const cleaned = cleanFilecode(rawVal)
    if (cleaned && cleaned.length >= 5) return cleaned
  }
  return ''
}

function buildFullEmbedUrl(embedDomain, hostType, filecode, infoObj = null, uploadRes = null, baseUrl = '') {
  const pureCode = cleanFilecode(filecode)
  const fallbackDom = deriveFallbackDomain(hostType, baseUrl)
  const cleanDomain = (embedDomain || fallbackDom).replace(/\/+$/, '')

  const objList = [infoObj, unwrapItem(infoObj), uploadRes, unwrapItem(uploadRes)].filter(
    (o) => o && typeof o === 'object'
  )

  for (const obj of objList) {
    const iframeSrcMatch =
      typeof obj.embed_code === 'string'
        ? obj.embed_code.match(/src=["']([^"']+)["']/i)?.[1]
        : ''

    const candidates = [
      obj.protected_embed,
      obj.embed_url,
      obj.file_embed_url,
      obj.player_url,
      obj.embed,
      iframeSrcMatch,
      obj.file_link,
      obj.link,
      obj.url,
    ].filter((u) => typeof u === 'string' && u.trim())

    for (const rawHostUrl of candidates) {
      try {
        const parsed = rawHostUrl.startsWith('http')
          ? new URL(rawHostUrl.trim())
          : new URL(rawHostUrl.trim(), cleanDomain)
        const pathname = parsed.pathname.replace(/^\/(?:d|v|f)\//i, '/e/')
        const candidateCode = cleanFilecode(pathname)
        if (
          pathname &&
          pathname !== '/' &&
          !pathname.includes('http') &&
          !isTransferCode(candidateCode) &&
          (!pureCode || isTransferCode(pureCode) || pathname.includes(pureCode))
        ) {
          return `${cleanDomain}${pathname}`
        }
      } catch {
        // fallback
      }
    }

    const realCode = cleanFilecode(
      obj.final_file_code || obj.file_code || obj.filecode || obj.code || pureCode
    )
    const slug = String(obj.slug || obj.file_slug || '').trim()
    if (slug && realCode && !isTransferCode(realCode)) {
      return `${cleanDomain}/e/${realCode}/${slug}`
    }
    if (realCode && !isTransferCode(realCode) && realCode !== pureCode) {
      return `${cleanDomain}/e/${realCode}`
    }
  }

  if (pureCode && !isTransferCode(pureCode)) {
    return `${cleanDomain}/e/${pureCode}`
  }

  return ''
}

function detectHostType(url, knownHostnames) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    const bareHost = host.replace(/^www\./, '')
    if (knownHostnames[host]) return knownHostnames[host]
    if (knownHostnames[bareHost]) return knownHostnames[bareHost]
    if (host.includes('vidara')) return 'vidara'
    if (host.includes('byse')) return 'byse'
    if (host.includes('lulu')) return 'lulu'
    if (host.includes('voe')) return 'voe'
    if (
      host.includes('dood') ||
      host.includes('ds2play') ||
      host.includes('d000d') ||
      host.includes('do7go')
    ) {
      return 'dood'
    }
  } catch {
    // ignore
  }
  return 'unknown'
}

async function checkSingleServerStatus(url, knownHostnames, apiByType, useCache = false) {
  const hostType = detectHostType(url, knownHostnames)
  const candidates = extractFileCodeCandidates(url)
  const primaryCode = candidates[0] || ''
  const apiRow = apiByType[hostType]

  if (candidates.length === 0 || !apiRow?.api_key) {
    return {
      url,
      hostType,
      filecode: primaryCode,
      active: null,
      statusText: !apiRow ? 'No active API' : 'Invalid URL',
    }
  }

  const cacheKey = `${hostType}:${primaryCode}`
  if (useCache) {
    const cached = statusCache.get(cacheKey)
    if (cached && Date.now() - cached.ts < STATUS_CACHE_TTL_MS) {
      return { ...cached.data, url }
    }
  }

  let result = null

  try {
    if (hostType === 'vidara') {
      const base = (apiRow.base_url || 'https://api.vidara.so/v1').replace(/\/+$/, '')
      for (const code of candidates) {
        const res = await fetch(
          `${base}/video/info?api_key=${encodeURIComponent(apiRow.api_key)}&filecode=${encodeURIComponent(code)}`,
          { signal: AbortSignal.timeout(4000), cache: 'no-store' }
        ).then((r) => r.json())

        const info = res?.data || (Array.isArray(res?.result) ? res.result[0] : res?.result)
        const isActive = Boolean(
          info &&
          (info.filecode || info.title || info.video_title || Number(info.size || info.length || info.video_length || 0) > 0) &&
          res?.status !== 404
        )
        if (isActive) {
          result = { url, hostType, filecode: code, active: true, statusText: 'Active' }
          break
        }
      }
      if (!result) {
        result = { url, hostType, filecode: primaryCode, active: false, statusText: 'Inactive' }
      }
    } else {
      const base = apiRow.base_url.replace(/\/+$/, '')
      for (const code of candidates) {
        const res = await fetch(
          `${base}/file/info?key=${encodeURIComponent(apiRow.api_key)}&file_code=${encodeURIComponent(code)}`,
          { signal: AbortSignal.timeout(4000), cache: 'no-store' }
        ).then((r) => r.json())

        const rawRes = res?.result
        const info = Array.isArray(rawRes) ? rawRes[0] : rawRes?.[code] || rawRes
        const infoStatus = String(info?.status || '').toLowerCase()
        const isDisabledOrMissing =
          infoStatus === 'content_disabled' ||
          infoStatus === 'deleted' ||
          infoStatus === 'not_found' ||
          Number(info?.status) === 404

        const isActive = Boolean(
          res?.status === 200 &&
          info &&
          !isDisabledOrMissing &&
          (info.file_code ||
            info.filecode ||
            info.code ||
            info.file_title ||
            info.title ||
            Number(info.file_length || info.length || info.file_size || 0) > 0)
        )
        if (isActive) {
          result = { url, hostType, filecode: code, active: true, statusText: 'Active' }
          break
        }
      }
      if (!result) {
        result = { url, hostType, filecode: primaryCode, active: false, statusText: 'Inactive' }
      }
    }
  } catch {
    result = {
      url,
      hostType,
      filecode: primaryCode,
      active: false,
      statusText: 'Unreachable',
    }
  }

  statusCache.set(cacheKey, { data: result, ts: Date.now() })
  return result
}

function isLikelyStreamUrl(u) {
  if (!u || typeof u !== 'string' || !u.startsWith('http')) return false
  const lower = u.toLowerCase()
  if (/\.(jpg|jpeg|png|webp|gif|svg|css|js|woff|vtt|srt)(\?|$)/i.test(lower)) return false
  return /\.(mp4|m3u8|webm|mov|mkv)(\?|$)/i.test(lower) || lower.includes('/hls/') || lower.includes('master.m3u8')
}

async function tryExtractRawStreamUrl(activeUrl, sourceHostType, sourceApi) {
  const candidates = extractFileCodeCandidates(activeUrl)
  const filecode = candidates[0] || ''
  if (!filecode) return ''

  if (sourceHostType === 'vidara') {
    if (sourceApi?.api_key) {
      try {
        const base = (sourceApi.base_url || 'https://api.vidara.so/v1').replace(/\/+$/, '')
        const infoRes = await fetch(
          `${base}/video/info?api_key=${encodeURIComponent(sourceApi.api_key)}&filecode=${encodeURIComponent(filecode)}`,
          { signal: AbortSignal.timeout(4000), cache: 'no-store' }
        ).then((r) => r.json())
        const info = infoRes?.data || (Array.isArray(infoRes?.result) ? infoRes.result[0] : infoRes?.result)
        const streamCandidates = [info?.direct_url, info?.download_url, info?.mp4_url, info?.video_url, info?.stream_url, info?.file]
        const hit = streamCandidates.find(isLikelyStreamUrl)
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
        const streamCandidates = [
          streamRes?.url,
          streamRes?.stream_url,
          streamRes?.mp4,
          streamRes?.hls,
          streamRes?.file,
          ...sourceList.map((s) => s?.url || s?.file || s?.src),
        ]
        const hit = streamCandidates.find((c) => typeof c === 'string' && c.startsWith('http'))
        if (hit) return hit
      } catch {
        // try next
      }
    }
  }

  if (sourceApi?.api_key && sourceApi?.base_url) {
    const base = sourceApi.base_url.replace(/\/+$/, '')
    for (const code of candidates) {
      for (const path of [
        `/file/direct?key=${encodeURIComponent(sourceApi.api_key)}&file_code=${encodeURIComponent(code)}`,
        `/file/info?key=${encodeURIComponent(sourceApi.api_key)}&file_code=${encodeURIComponent(code)}`,
      ]) {
        try {
          const res = await fetch(`${base}${path}`, {
            signal: AbortSignal.timeout(4000),
            cache: 'no-store',
          }).then((r) => r.json())
          const rawRes = res?.result
          const item = Array.isArray(rawRes) ? rawRes[0] : rawRes?.[code] || rawRes
          const streamCandidates = [
            item?.direct_link,
            item?.download_url,
            item?.file_url,
            item?.url,
            item?.mp4,
            res?.direct_link,
            res?.url,
          ]
          const hit = streamCandidates.find(isLikelyStreamUrl)
          if (hit) return hit
        } catch {
          // continue
        }
      }
    }
  }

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

async function resolveCustomHostUploadState(baseUrl, key, hostType, rawCode) {
  const startCode = cleanFilecode(rawCode)

  const [infoRes, statusRes, encRes] = await Promise.all([
    fetch(`${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(startCode)}`, {
      signal: AbortSignal.timeout(4000),
      cache: 'no-store',
    })
      .then((r) => r.json())
      .catch(() => null),
    fetch(`${baseUrl}/urlupload/status?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(startCode)}`, {
      signal: AbortSignal.timeout(4000),
      cache: 'no-store',
    })
      .then((r) => r.json())
      .catch(() => null),
    hostType !== 'dood' && !isTransferCode(startCode)
      ? fetch(`${baseUrl}/file/encodings?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(startCode)}`, {
          signal: AbortSignal.timeout(4000),
          cache: 'no-store',
        })
          .then((r) => r.json())
          .catch(() => null)
      : Promise.resolve(null),
  ])

  let infoItem = unwrapItem(infoRes, startCode)
  let statusItem = unwrapItem(statusRes, startCode)
  const encItem = unwrapItem(encRes, startCode)

  if (isTransferCode(startCode) && !statusItem?.final_file_code && !infoItem?.file_code) {
    const listRes = await fetch(`${baseUrl}/urlupload/list?key=${encodeURIComponent(key)}`, {
      signal: AbortSignal.timeout(4000),
      cache: 'no-store',
    })
      .then((r) => r.json())
      .catch(() => null)

    const listRows = Array.isArray(listRes?.result)
      ? listRes.result
      : Array.isArray(listRes?.data)
      ? listRes.data
      : []

    const matched = listRows.find(
      (r) =>
        cleanFilecode(r?.file_code || r?.filecode || r?.code) === startCode ||
        cleanFilecode(r?.id) === startCode
    )
    if (matched) statusItem = matched
  }

  let resolvedCode = startCode
  const candidateCodes = [
    statusItem?.final_file_code,
    infoItem?.final_file_code,
    infoItem?.file_code,
    infoItem?.filecode,
    infoItem?.code,
    cleanFilecode(infoItem?.protected_embed || infoItem?.embed_url || ''),
    statusItem?.file_code,
  ]
    .map((c) => cleanFilecode(c))
    .filter(Boolean)

  const nonTransferHit = candidateCodes.find((c) => !isTransferCode(c) && c.length >= 5)
  if (nonTransferHit) resolvedCode = nonTransferHit

  if (resolvedCode && resolvedCode !== startCode && !isTransferCode(resolvedCode)) {
    const freshInfo = await fetch(
      `${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedCode)}`,
      { signal: AbortSignal.timeout(4000), cache: 'no-store' }
    )
      .then((r) => r.json())
      .catch(() => null)
    const freshItem = unwrapItem(freshInfo, resolvedCode)
    if (freshItem && (freshItem.file_code || freshItem.title || freshItem.protected_embed || freshItem.length)) {
      infoItem = freshItem
    }
  }

  return { resolvedCode, infoItem, statusItem, encItem }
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
    const hasSize = Number(infoObj?.size || infoObj?.length || infoObj?.video_length || 0) > 0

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
      filecode,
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
      filecode,
      progress: ready ? 100 : progress,
      status: statusText,
      ready,
      failed,
      error: failed ? (remItem?.error || remItem?.msg || 'Remote upload failed on BYSE') : undefined,
    }
  }

  if (hostType === 'voe') {
    const infoRes = await fetch(
      `${base}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`,
      { signal: AbortSignal.timeout(4000), cache: 'no-store' }
    )
      .then((r) => r.json())
      .catch(() => null)

    const rawRes = infoRes?.result
    const infoItem = Array.isArray(rawRes) ? rawRes[0] : rawRes?.[filecode] || rawRes
    const ready = Boolean(infoItem && (Number(infoItem.length || 0) > 0 || infoItem.title))

    if (title && ready) {
      await fetch(
        `${base}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&title=${encodeURIComponent(title)}`,
        { cache: 'no-store' }
      ).catch(() => {})
    }

    return {
      success: true,
      filecode,
      progress: ready ? 100 : 35,
      status: ready ? 'ready' : 'processing',
      ready,
    }
  }

  const { resolvedCode, infoItem, statusItem, encItem } = await resolveCustomHostUploadState(
    base,
    key,
    hostType,
    filecode
  )

  const stillTransferring = isTransferCode(resolvedCode)
  const transferStatusStr = String(statusItem?.status || encItem?.status || '').toLowerCase()
  const failed = ['error', 'failed'].includes(transferStatusStr)
  const hasLength = Number(infoItem?.length || infoItem?.file_length || 0) > 0
  const progress = Number(
    statusItem?.progress ?? encItem?.progress ?? (hasLength && !stillTransferring ? 100 : 0)
  )
  const statusText =
    statusItem?.status ||
    encItem?.status ||
    (stillTransferring ? 'transferring' : hasLength ? 'ready' : 'processing')

  const ready =
    !stillTransferring &&
    !failed &&
    (hasLength ||
      Number(infoItem?.canplay || 0) === 1 ||
      Boolean(infoItem?.protected_embed || infoItem?.embed_url) ||
      progress >= 100 ||
      ['completed', 'finished', 'ready', 'done'].includes(transferStatusStr))

  if (title && !stillTransferring && (ready || infoItem?.file_code)) {
    await fetch(
      `${base}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedCode)}&title=${encodeURIComponent(title)}`,
      { cache: 'no-store' }
    ).catch(() => {})
  }

  return {
    success: true,
    filecode: resolvedCode,
    infoObj: infoItem,
    statusObj: statusItem,
    progress: ready ? 100 : progress,
    status: statusText,
    ready,
    failed,
    error: failed ? statusItem?.error || statusItem?.msg || 'Remote upload failed on host' : undefined,
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)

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
        knownHostnames[host.replace(/^www\./, '')] = (row.host_type || '').toLowerCase()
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
      urlList.map((url) => checkSingleServerStatus(url, knownHostnames, apiByType, false))
    )

    return NextResponse.json({ servers })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const body = await request.json()

    // Batch status check for Uploaded Videos cards
    if (body.action === 'batch_check') {
      const items = Array.isArray(body.items) ? body.items : []
      const force = Boolean(body.force)

      if (items.length === 0) {
        return NextResponse.json({ results: {} })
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
          knownHostnames[host.replace(/^www\./, '')] = (row.host_type || '').toLowerCase()
        } catch {
          // ignore
        }
      }

      const apiByType = {}
      for (const api of apisRes.data || []) {
        const t = (api.host_type || '').toLowerCase()
        if (api.is_active && !apiByType[t]) apiByType[t] = api
      }

      const results = {}
      await Promise.all(
        items.map(async (item) => {
          const urls = String(item.video_url || '')
            .split(',')
            .map((u) => u.trim())
            .filter(Boolean)

          const servers = await Promise.all(
            urls.map((u) => checkSingleServerStatus(u, knownHostnames, apiByType, !force))
          )
          results[item.id] = servers
        })
      )

      return NextResponse.json({ results })
    }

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

    if (!cleanTarget || cleanTarget === 'myvidster' || cleanTarget === 'unknown') {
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
        knownHostnames[host.replace(/^www\./, '')] = t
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

    const baseUrl = targetApi.base_url.replace(/\/+$/, '')
    const key = targetApi.api_key.trim()
    let uploadRes = null
    let newFilecode = ''
    let infoObj = null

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

      if (newFilecode) {
        if (title.trim()) {
          await fetch(
            `${baseUrl}/file/edit?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(newFilecode)}&file_title=${encodeURIComponent(title.trim())}&title=${encodeURIComponent(title.trim())}`,
            { cache: 'no-store' }
          ).catch(() => {})
        }
        const infoRes = await fetch(
          `${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(newFilecode)}`,
          { cache: 'no-store' }
        ).then((r) => r.json()).catch(() => null)
        infoObj = Array.isArray(infoRes?.result) ? infoRes.result[0] : infoRes?.result
      }
    } else if (cleanTarget === 'voe') {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      newFilecode = extractReturnedFilecode(uploadRes, true)

      if (!newFilecode) {
        const queueId = uploadRes?.result?.id || uploadRes?.id
        if (queueId) {
          for (let attempt = 0; attempt < 2; attempt++) {
            await new Promise((r) => setTimeout(r, 1500))
            const listRes = await fetch(
              `${baseUrl}/upload/url/list?key=${encodeURIComponent(key)}&id=${encodeURIComponent(queueId)}`,
              { cache: 'no-store' }
            ).then((r) => r.json()).catch(() => null)
            const rows = listRes?.list?.data || listRes?.result?.data || (Array.isArray(listRes?.result) ? listRes.result : [])
            const item = rows.find((r) => String(r?.id) === String(queueId)) || rows[0]
            if (item?.file_code) {
              newFilecode = cleanFilecode(item.file_code)
              break
            }
          }
        }
      }

      if (newFilecode && title.trim()) {
        await fetch(
          `${baseUrl}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(newFilecode)}&title=${encodeURIComponent(title.trim())}`,
          { cache: 'no-store' }
        ).catch(() => {})
      }
    } else if (cleanTarget === 'dood') {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}${
        title.trim() ? `&new_title=${encodeURIComponent(title.trim())}` : ''
      }`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      newFilecode = extractReturnedFilecode(uploadRes)
    } else {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}${
        title.trim() ? `&new_title=${encodeURIComponent(title.trim())}` : ''
      }`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      newFilecode = extractReturnedFilecode(uploadRes)

      // Resolve remote-upload transfer code (ru...) -> final_file_code before saving to Supabase
      if (newFilecode && isTransferCode(newFilecode)) {
        for (let attempt = 0; attempt < 4; attempt++) {
          const check = await pollUploadStatus(cleanTarget, newFilecode, title.trim(), targetApi)
          if (check.failed) {
            return NextResponse.json(
              { error: check.error || `${cleanTarget.toUpperCase()} remote transfer failed.` },
              { status: 400 }
            )
          }
          if (check.filecode && !isTransferCode(check.filecode)) {
            newFilecode = check.filecode
            infoObj = check.infoObj || null
            break
          }
          await new Promise((r) => setTimeout(r, 2000))
        }
      }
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

    if (isTransferCode(newFilecode)) {
      return NextResponse.json(
        {
          pendingTransfer: true,
          transferCode: newFilecode,
          error: `${cleanTarget.toUpperCase()} queued transfer (${newFilecode}) and hasn't assigned a final file code yet. Use GitHub Runner Relay to upload directly and save the final link immediately.`,
        },
        { status: 202 }
      )
    }

    const embedDomain = (
      activeDomainsByType[cleanTarget] ||
      deriveFallbackDomain(cleanTarget, baseUrl)
    ).replace(/\/+$/, '')

    const newEmbedUrl = buildFullEmbedUrl(
      embedDomain,
      cleanTarget,
      newFilecode,
      infoObj,
      uploadRes,
      baseUrl
    )

    if (!newEmbedUrl) {
      return NextResponse.json(
        { error: `Could not build a valid embed URL for ${cleanTarget.toUpperCase()}.` },
        { status: 400 }
      )
    }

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