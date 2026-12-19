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

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const DEAD_STATUS_VALUES = new Set([
  'deleted',
  'removed',
  'disabled',
  'content_disabled',
  'dmca',
  'blocked',
  'banned',
  'error',
  'not_found',
  '404',
  'expired',
  'suspended',
  'failed',
])

const DEAD_HTML_REGEX =
  /(?:file\s+(?:was|has\s+been)\s+deleted|video\s+(?:was|has\s+been)\s+(?:deleted|removed)|(?:file|video|page)\s+not\s+found|no\s+longer\s+available|this\s+(?:video|file)\s+(?:is\s+unavailable|does\s+not\s+exist|has\s+expired)|content\s+(?:is\s+)?disabled|removed\s+due\s+to\s+(?:copyright|dmca)|404\s+not\s+found|file\s+is\s+no\s+longer\s+available)/i

const CF_CHALLENGE_REGEX =
  /(?:just\s+a\s+moment\.\.\.|cf-browser-verification|challenge-platform|attention\s+required!\s*\|\s*cloudflare|enable\s+javascript\s+and\s+cookies\s+to\s+continue)/i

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
  const s = String(code || '').trim()
  return /^ru[a-z0-9_-]+$/i.test(s) || s.startsWith('voequeue:')
}

function isDecoyOrAdUrl(u) {
  if (!u || typeof u !== 'string') return true
  const lower = u.toLowerCase()
  return (
    lower.includes('test-videos.co.uk') ||
    lower.includes('big_buck_bunny') ||
    lower.includes('bigbuckbunny') ||
    /(doubleclick|googlesyndication|adservice|popads|exoclick|juicyads|trafficjunky|vast|ima3)/i.test(
      lower
    )
  )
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
      obj.fileCode ||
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
        let pathname = parsed.pathname.replace(/^\/(?:d|v|f)\//i, '/e/')
        if (hostType === 'voe' && pureCode && pathname === `/${pureCode}`) {
          pathname = `/e/${pureCode}`
        }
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
      obj.final_file_code || obj.file_code || obj.fileCode || obj.filecode || obj.code || pureCode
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

async function mergeAndSaveVideoUrl(videoId, targetHostType, newEmbedUrl, knownHostnames) {
  const { data: row, error: fetchErr } = await supabase
    .from('videos')
    .select('id, video_url')
    .eq('id', videoId)
    .single()

  if (fetchErr) throw fetchErr

  const existingUrls = String(row?.video_url || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean)

  let replaced = false
  const mergedUrls = existingUrls.map((u) => {
    const t = detectHostType(u, knownHostnames)
    if (!replaced && t === targetHostType) {
      replaced = true
      return newEmbedUrl
    }
    return u
  })

  if (!replaced) {
    if (targetHostType === 'vidara') mergedUrls.unshift(newEmbedUrl)
    else mergedUrls.push(newEmbedUrl)
  }

  const updatedVideoUrl = mergedUrls.join(',')
  const { error: dbErr } = await supabase
    .from('videos')
    .update({ video_url: updatedVideoUrl })
    .eq('id', videoId)

  if (dbErr) throw dbErr
  return updatedVideoUrl
}

function isLikelyStreamUrl(u) {
  if (!u || typeof u !== 'string' || !u.startsWith('http')) return false
  if (isDecoyOrAdUrl(u)) return false
  const lower = u.toLowerCase()
  if (/\.(jpg|jpeg|png|webp|gif|svg|css|js|woff|vtt|srt)(\?|$)/i.test(lower)) return false
  return /\.(mp4|m3u8|webm|mov|mkv)(\?|$)/i.test(lower) || lower.includes('/hls/') || lower.includes('master.m3u8')
}

function decodeVoeJsonPayload(encoded) {
  if (!encoded || typeof encoded !== 'string') return null
  try {
    let step1 = encoded.replace(/[a-zA-Z]/g, (c) =>
      String.fromCharCode((c <= 'Z' ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26)
    )
    for (const tok of ['@$', '^^', '~@', '%?', '*~', '!!', '#_']) {
      step1 = step1.split(tok).join('_')
    }
    step1 = step1.replace(/_/g, '')
    const step3 = Buffer.from(step1, 'base64').toString('utf8')
    let step4 = ''
    for (let i = 0; i < step3.length; i++) {
      step4 += String.fromCharCode(step3.charCodeAt(i) - 3)
    }
    const reversed = step4.split('').reverse().join('')
    const jsonStr = Buffer.from(reversed, 'base64').toString('utf8')
    const parsed = JSON.parse(jsonStr)
    const hit = parsed?.source || parsed?.direct_access_url || parsed?.file || parsed?.hls
    if (typeof hit === 'string' && isLikelyStreamUrl(hit)) {
      return hit
    }
  } catch {
    // ignore if format changed
  }
  return null
}

function evaluateApiInfoPayload(hostType, res, code) {
  if (!res || typeof res !== 'object') {
    return { state: 'inconclusive', reason: 'Invalid JSON' }
  }

  const topStatusNum = Number(res.status)
  const topMsg = String(res.msg || res.message || res.error || '').toLowerCase()

  if (
    res.success === false ||
    (res.status !== undefined && !isNaN(topStatusNum) && topStatusNum >= 400) ||
    DEAD_STATUS_VALUES.has(String(res.status || '').toLowerCase())
  ) {
    const isNotFound =
      topStatusNum === 404 ||
      topMsg.includes('not found') ||
      topMsg.includes('no file') ||
      topMsg.includes('deleted')
    return {
      state: isNotFound ? 'dead' : 'inconclusive',
      reason: isNotFound ? 'Not Found' : res.msg || res.error || `HTTP ${res.status}`,
    }
  }

  let info = null
  if (hostType === 'vidara') {
    info = res.data || (Array.isArray(res.result) ? res.result[0] : res.result)
    if (!info && (res.filecode || res.title || res.video_title)) info = res
  } else {
    const rawRes = res.result ?? res.data ?? res.file ?? res.files
    if (Array.isArray(rawRes)) {
      info =
        rawRes.find(
          (x) =>
            String(x?.file_code || x?.fileCode || x?.filecode || x?.code || '').toLowerCase() ===
            String(code || '').toLowerCase()
        ) || rawRes[0]
    } else if (rawRes && typeof rawRes === 'object') {
      info = rawRes[code] && typeof rawRes[code] === 'object' ? rawRes[code] : rawRes
    } else if (res.file_code || res.fileCode || res.filecode || res.code || res.title || res.file_title) {
      info = res
    }
  }

  if (!info || typeof info !== 'object') {
    return { state: 'dead', reason: 'Inactive' }
  }

  const infoStatusStr = String(
    info.status || info.video_status || info.file_status || info.state || ''
  ).toLowerCase()
  const infoStatusNum = Number(info.status)

  if (
    DEAD_STATUS_VALUES.has(infoStatusStr) ||
    (!isNaN(infoStatusNum) && infoStatusNum >= 400) ||
    info.deleted === true ||
    Number(info.deleted) === 1 ||
    info.is_deleted === true ||
    info.disabled === true ||
    Number(info.disabled) === 1 ||
    (info.canplay !== undefined && Number(info.canplay) === 0) ||
    info.can_play === false
  ) {
    return { state: 'dead', reason: infoStatusStr === 'dmca' ? 'DMCA / Disabled' : 'Inactive' }
  }

  const sizeVal = Number(
    info.file_length || info.length || info.video_length || info.file_size || info.size || info.duration || 0
  )
  const hasCodeOrTitle = Boolean(
    info.filecode ||
      info.file_code ||
      info.fileCode ||
      info.code ||
      info.file_title ||
      info.video_title ||
      info.title ||
      info.name
  )

  if (sizeVal > 0 || hasCodeOrTitle) {
    return { state: 'active', reason: 'Active' }
  }

  return { state: 'dead', reason: 'Inactive' }
}

async function checkVidaraStreamEndpoint(url, filecode) {
  if (!filecode) return { state: 'inconclusive', reason: 'Invalid code' }
  const origins = ['https://vidara.so']
  try {
    const origin = new URL(url).origin
    if (!origins.includes(origin)) origins.unshift(origin)
  } catch {
    // ignore
  }

  for (const origin of origins) {
    try {
      const resp = await fetch(`${origin}/api/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': CHROME_UA,
          Referer: url,
        },
        body: JSON.stringify({ filecode, device: 'web', codecs: [] }),
        signal: AbortSignal.timeout(5500),
        cache: 'no-store',
      })

      if (resp.status === 404 || resp.status === 410) {
        return { state: 'dead', reason: 'Not Found' }
      }

      const data = await resp.json().catch(() => null)
      if (!data) continue

      const sourceList = Array.isArray(data.sources) ? data.sources : []
      const hasPlayable = [
        data.streaming_url,
        data.url,
        data.stream_url,
        data.mp4,
        data.hls,
        data.file,
        ...sourceList.map((s) => s?.url || s?.file || s?.src),
      ].some((c) => typeof c === 'string' && isLikelyStreamUrl(c))

      if (hasPlayable) {
        return { state: 'active', reason: 'Active' }
      }

      const errStr = String(data.error || data.message || data.msg || '').toLowerCase()
      if (
        resp.status >= 400 ||
        errStr.includes('not found') ||
        errStr.includes('deleted') ||
        errStr.includes('removed') ||
        errStr.includes('dmca')
      ) {
        return { state: 'dead', reason: 'Deleted / Unavailable' }
      }
    } catch {
      // try next origin
    }
  }

  return { state: 'inconclusive', reason: 'Stream check inconclusive' }
}

async function checkHtmlPageSignals(targetUrl, hostType) {
  if (!isSafePublicUrl(targetUrl)) return { state: 'inconclusive', reason: 'Unsafe URL' }

  let currentUrl = targetUrl
  for (let hop = 0; hop < 3; hop++) {
    try {
      const resp = await fetch(currentUrl, {
        headers: {
          'User-Agent': CHROME_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          Referer: targetUrl,
        },
        signal: AbortSignal.timeout(6500),
        cache: 'no-store',
      })

      if (resp.status === 404 || resp.status === 410) {
        return { state: 'dead', reason: 'HTTP 404' }
      }

      const html = await resp.text().catch(() => '')
      if (!html) {
        return { state: 'inconclusive', reason: `HTTP ${resp.status}` }
      }

      if (CF_CHALLENGE_REGEX.test(html) || resp.status === 403 || resp.status === 429) {
        return { state: 'inconclusive', reason: 'CF / Bot Guard' }
      }

      if (DEAD_HTML_REGEX.test(html)) {
        return { state: 'dead', reason: 'Deleted / Removed' }
      }

      if (hostType === 'voe') {
        const voeJsonMatch = html.match(
          /<script[^>]+type=["']application\/json["'][^>]*>\s*\[\s*"([^"]{20,})"\s*\]\s*<\/script>/i
        )
        if (voeJsonMatch?.[1] && decodeVoeJsonPayload(voeJsonMatch[1])) {
          return { state: 'active', reason: 'Active' }
        }
      }

      const jsRedir =
        html.match(/window\.location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]/i) ||
        html.match(/window\.location\.replace\(\s*['"](https?:\/\/[^'"]+)['"]\s*\)/i)

      if (jsRedir?.[1] && jsRedir[1] !== currentUrl && isSafePublicUrl(jsRedir[1])) {
        currentUrl = jsRedir[1]
        continue
      }

      const hasLivePlayer =
        /(?:downloadCsrfToken|jwplayer|videojs|plyr|VOEPlayer|pass_md5|master\.m3u8|\.m3u8["'?\\]|<video[^>]*>|<source[^>]+src=)/i.test(
          html
        ) ||
        /["'](?:hls|sources|file|streaming_url)["']\s*:/i.test(html)

      if (hasLivePlayer) {
        return { state: 'active', reason: 'Active' }
      }

      return { state: 'inconclusive', reason: 'No player signal' }
    } catch {
      return { state: 'inconclusive', reason: 'Timeout' }
    }
  }

  return { state: 'inconclusive', reason: 'Redirect loop' }
}

async function checkEmbedPageStatus(url, hostType, candidates) {
  const code = candidates[0] || ''

  if (hostType === 'vidara') {
    const streamCheck = await checkVidaraStreamEndpoint(url, code)
    if (streamCheck.state !== 'inconclusive') return streamCheck
  }

  const embedCheck = await checkHtmlPageSignals(url, hostType)
  if (embedCheck.state !== 'inconclusive') return embedCheck

  if (hostType === 'filehost' || hostType === 'unknown') {
    try {
      const parsed = new URL(url)
      const watchPath = parsed.pathname.replace(/^\/(?:e|d|f)\//i, '/v/')
      if (watchPath !== parsed.pathname) {
        const watchCheck = await checkHtmlPageSignals(`${parsed.origin}${watchPath}`, hostType)
        if (watchCheck.state !== 'inconclusive') return watchCheck
      }
    } catch {
      // ignore
    }
  }

  return embedCheck
}

async function batchQueryVoeCodes(codes, voeApis) {
  const verdictByCode = {}
  const uniqueCodes = Array.from(new Set(codes.map((c) => c.trim()).filter(Boolean)))
  if (uniqueCodes.length === 0 || !Array.isArray(voeApis) || voeApis.length === 0) {
    return verdictByCode
  }

  for (const apiRow of voeApis) {
    if (!apiRow?.api_key) continue
    const base = (apiRow.base_url || 'https://voe.sx/api').replace(/\/+$/, '')
    const remaining = uniqueCodes.filter((c) => verdictByCode[c.toLowerCase()]?.active !== true)
    if (remaining.length === 0) break

    try {
      const resp = await fetch(
        `${base}/file/info?key=${encodeURIComponent(apiRow.api_key)}&file_code=${encodeURIComponent(remaining.join(','))}`,
        {
          headers: { 'User-Agent': CHROME_UA },
          signal: AbortSignal.timeout(8000),
          cache: 'no-store',
        }
      )
      const json = await resp.json().catch(() => null)
      if (!json) continue

      const rawRes = json.result ?? json.data
      const items = Array.isArray(rawRes)
        ? rawRes
        : rawRes && typeof rawRes === 'object'
        ? Object.entries(rawRes).map(([k, v]) =>
            v && typeof v === 'object' ? { fileCode: k, ...v } : { fileCode: k }
          )
        : []

      for (const item of items) {
        const itemCode = String(
          item?.fileCode || item?.file_code || item?.filecode || item?.code || ''
        ).trim()
        if (!itemCode) continue
        const keyLower = itemCode.toLowerCase()
        const evalRes = evaluateApiInfoPayload(
          'voe',
          { status: json.status ?? 200, success: json.success, result: [item] },
          itemCode
        )

        if (evalRes.state === 'active') {
          verdictByCode[keyLower] = {
            active: true,
            statusText: 'Active',
            filecode: itemCode,
          }
        } else if (evalRes.state === 'dead' && !verdictByCode[keyLower]) {
          verdictByCode[keyLower] = {
            active: false,
            statusText: evalRes.reason || 'Inactive',
            filecode: itemCode,
          }
        }
      }
    } catch {
      // try next VOE API key if any
    }
  }

  return verdictByCode
}

async function checkSingleServerStatus(
  url,
  knownHostnames,
  apisByType,
  useCache = false,
  options = {}
) {
  const { skipEmbedVerifyOnActive = false, precheckedVoeMap = null } = options
  const hostType = detectHostType(url, knownHostnames)
  const candidates = extractFileCodeCandidates(url)
  const primaryCode = candidates[0] || ''
  const hostApis = apisByType[hostType] || []

  if (candidates.length === 0) {
    return {
      url,
      hostType,
      filecode: primaryCode,
      active: null,
      statusText: 'Invalid URL',
    }
  }

  const cacheKey = `v2:${hostType}:${primaryCode}`
  if (useCache) {
    const cached = statusCache.get(cacheKey)
    if (cached && Date.now() - cached.ts < STATUS_CACHE_TTL_MS) {
      return { ...cached.data, url }
    }
  }

  // Use mass VOE batch result if already fetched in batch_check
  if (hostType === 'voe' && precheckedVoeMap) {
    for (const c of candidates) {
      const hit = precheckedVoeMap[c.toLowerCase()]
      if (hit && hit.active === true) {
        const resObj = {
          url,
          hostType,
          filecode: hit.filecode || c,
          active: true,
          statusText: 'Active',
        }
        statusCache.set(cacheKey, { data: resObj, ts: Date.now() })
        return resObj
      }
    }
  }

  let apiVerdict = null

  if (hostApis.length > 0) {
    for (const apiRow of hostApis) {
      if (!apiRow?.api_key) continue
      const base = (
        apiRow.base_url ||
        (hostType === 'vidara' ? 'https://api.vidara.so/v1' : '')
      ).replace(/\/+$/, '')
      if (!base) continue

      for (const code of candidates) {
        const endpoints =
          hostType === 'vidara'
            ? [`${base}/video/info?api_key=${encodeURIComponent(apiRow.api_key)}&filecode=${encodeURIComponent(code)}`]
            : [
                `${base}/file/info?key=${encodeURIComponent(apiRow.api_key)}&file_code=${encodeURIComponent(code)}`,
                `${base}/video/info?api_key=${encodeURIComponent(apiRow.api_key)}&filecode=${encodeURIComponent(code)}`,
              ]

        for (const ep of endpoints) {
          try {
            const resp = await fetch(ep, {
              headers: { 'User-Agent': CHROME_UA },
              signal: AbortSignal.timeout(7000),
              cache: 'no-store',
            })
            const json = await resp.json().catch(() => null)
            if (!json) continue

            const evalRes = evaluateApiInfoPayload(hostType, json, code)
            if (evalRes.state === 'active') {
              apiVerdict = { state: 'active', code, reason: 'Active' }
              break
            }
            if (evalRes.state === 'dead' && !apiVerdict) {
              apiVerdict = { state: 'dead', code, reason: evalRes.reason }
            }
          } catch {
            // try next endpoint / API key
          }
        }
        if (apiVerdict?.state === 'active') break
      }
      if (apiVerdict?.state === 'active') break
    }
  }

  let finalActive = null
  let finalStatusText = 'No active API'
  const resolvedCode = apiVerdict?.code || primaryCode

  if (apiVerdict?.state === 'active') {
    if (skipEmbedVerifyOnActive) {
      if (hostType === 'vidara') {
        const streamCheck = await checkVidaraStreamEndpoint(url, resolvedCode)
        if (streamCheck.state === 'dead') {
          finalActive = false
          finalStatusText = streamCheck.reason || 'Deleted'
        } else {
          finalActive = true
          finalStatusText = 'Active'
        }
      } else {
        finalActive = true
        finalStatusText = 'Active'
      }
    } else {
      const embedCheck = await checkEmbedPageStatus(url, hostType, candidates)
      if (embedCheck.state === 'dead') {
        finalActive = false
        finalStatusText = embedCheck.reason || 'Deleted'
      } else {
        finalActive = true
        finalStatusText = 'Active'
      }
    }
  } else {
    const embedCheck = await checkEmbedPageStatus(url, hostType, candidates)
    if (embedCheck.state === 'active') {
      finalActive = true
      finalStatusText = 'Active'
    } else if (embedCheck.state === 'dead') {
      finalActive = false
      finalStatusText = embedCheck.reason || 'Inactive'
    } else if (apiVerdict?.state === 'dead') {
      finalActive = false
      finalStatusText = apiVerdict.reason || 'Inactive'
    } else {
      finalActive = null
      finalStatusText = hostApis.length === 0 ? 'No active API' : 'Unreachable'
    }
  }

  const result = {
    url,
    hostType,
    filecode: resolvedCode,
    active: finalActive,
    statusText: finalStatusText,
  }

  if (finalActive !== null) {
    statusCache.set(cacheKey, { data: result, ts: Date.now() })
  }

  return result
}

async function tryExtractRawStreamUrl(activeUrl, sourceHostType, sourceApi, targetHostType = '') {
  const candidates = extractFileCodeCandidates(activeUrl)
  const filecode = candidates[0] || ''
  if (!filecode) return ''

  if (targetHostType === 'filehost') {
    if (sourceHostType === 'voe') {
      return `https://voe.sx/e/${filecode}`
    }
    if (sourceHostType === 'vidara') {
      try {
        const origin = new URL(activeUrl).origin
        return `${origin}/${filecode}`
      } catch {
        return `https://vidara.so/${filecode}`
      }
    }
  }

  if (sourceHostType === 'vidara') {
    if (sourceApi?.api_key) {
      try {
        const base = (sourceApi.base_url || 'https://api.vidara.so/v1').replace(/\/+$/, '')
        const infoRes = await fetch(
          `${base}/video/info?api_key=${encodeURIComponent(sourceApi.api_key)}&filecode=${encodeURIComponent(filecode)}`,
          { signal: AbortSignal.timeout(5000), cache: 'no-store' }
        ).then((r) => r.json())
        const info = infoRes?.data || (Array.isArray(infoRes?.result) ? infoRes.result[0] : infoRes?.result)
        const streamCandidates = [
          info?.direct_url,
          info?.download_url,
          info?.mp4_url,
          info?.video_url,
          info?.streaming_url,
          info?.stream_url,
          info?.file,
        ]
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
            'User-Agent': CHROME_UA,
            Referer: activeUrl,
          },
          body: JSON.stringify({ filecode, device: 'web', codecs: [] }),
          signal: AbortSignal.timeout(5000),
          cache: 'no-store',
        }).then((r) => r.json())

        const sourceList = Array.isArray(streamRes?.sources) ? streamRes.sources : []
        const streamCandidates = [
          streamRes?.streaming_url,
          streamRes?.url,
          streamRes?.stream_url,
          streamRes?.mp4,
          streamRes?.hls,
          streamRes?.file,
          ...sourceList.map((s) => s?.url || s?.file || s?.src),
        ]
        const hit = streamCandidates.find((c) => typeof c === 'string' && isLikelyStreamUrl(c))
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
            signal: AbortSignal.timeout(5000),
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
    let currentUrl = activeUrl
    for (let hop = 0; hop < 3; hop++) {
      try {
        const html = await fetch(currentUrl, {
          headers: { 'User-Agent': CHROME_UA, Referer: activeUrl },
          signal: AbortSignal.timeout(5500),
          cache: 'no-store',
        }).then((r) => r.text())

        const voeJsonMatch = html.match(/<script[^>]+type=["']application\/json["'][^>]*>\s*\[\s*"([^"]{20,})"\s*\]\s*<\/script>/i)
        if (voeJsonMatch?.[1]) {
          const decodedVoe = decodeVoeJsonPayload(voeJsonMatch[1])
          if (decodedVoe) return decodedVoe
        }

        const mp4Rx = /(https?:\/\/[^\s"'<>\\]+\.(?:mp4|m3u8)(?:\?[^\s"'<>\\]*)?)/gi
        let m
        while ((m = mp4Rx.exec(html)) !== null) {
          const cleaned = m[1].replace(/&amp;/g, '&')
          if (isLikelyStreamUrl(cleaned)) return cleaned
        }

        const jsRedir =
          html.match(/window\.location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]/i) ||
          html.match(/window\.location\.replace\(\s*['"](https?:\/\/[^'"]+)['"]\s*\)/i)
        if (jsRedir?.[1] && jsRedir[1] !== currentUrl && isSafePublicUrl(jsRedir[1])) {
          currentUrl = jsRedir[1]
          continue
        }
        break
      } catch {
        break
      }
    }
  }

  return ''
}

async function resolveCustomHostUploadState(baseUrl, key, hostType, rawCode) {
  const startCode = cleanFilecode(rawCode)

  const [infoRes, statusRes, encRes] = await Promise.all([
    fetch(`${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(startCode)}`, {
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    })
      .then((r) => r.json())
      .catch(() => null),
    fetch(`${baseUrl}/urlupload/status?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(startCode)}`, {
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    })
      .then((r) => r.json())
      .catch(() => null),
    hostType !== 'dood' && !isTransferCode(startCode)
      ? fetch(`${baseUrl}/file/encodings?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(startCode)}`, {
          signal: AbortSignal.timeout(5000),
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
      signal: AbortSignal.timeout(5000),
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
      { signal: AbortSignal.timeout(5000), cache: 'no-store' }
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

async function pollUploadStatus(hostType, filecode, title, apiRow, activeEmbedDomain = '') {
  if (!apiRow?.api_key || !filecode) {
    return { success: false, ready: false, progress: 0, status: 'unknown', error: 'No active API' }
  }

  const base = apiRow.base_url.replace(/\/+$/, '')
  const key = apiRow.api_key.trim()

  if (hostType === 'vidara') {
    const [statusRes, infoRes] = await Promise.all([
      fetch(`${base}/video/status?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
      fetch(`${base}/video/info?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(5000),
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
      embedUrl: buildFullEmbedUrl(activeEmbedDomain, hostType, filecode, infoObj, null, base),
      progress: ready ? 100 : progress,
      status: statusText,
      ready,
    }
  }

  if (hostType === 'byse') {
    const [remRes, encRes, infoRes] = await Promise.all([
      fetch(`${base}/remote/status?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
      fetch(`${base}/encoding/status?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
      fetch(`${base}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`, {
        signal: AbortSignal.timeout(5000),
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
      embedUrl: buildFullEmbedUrl(activeEmbedDomain, hostType, filecode, infoItem, remItem, base),
      progress: ready ? 100 : progress,
      status: statusText,
      ready,
      failed,
      error: failed ? (remItem?.error || remItem?.msg || 'Remote upload failed on BYSE') : undefined,
    }
  }

  if (hostType === 'voe') {
    if (filecode.startsWith('voequeue:')) {
      const [, queueId, fallbackCode] = filecode.split(':')
      const listRes = await fetch(
        `${base}/upload/url/list?key=${encodeURIComponent(key)}&id=${encodeURIComponent(queueId)}`,
        { signal: AbortSignal.timeout(5000), cache: 'no-store' }
      )
        .then((r) => r.json())
        .catch(() => null)

      const rows =
        listRes?.list?.data ||
        listRes?.result?.data ||
        (Array.isArray(listRes?.result) ? listRes.result : []) ||
        (Array.isArray(listRes?.list) ? listRes.list : []) ||
        []

      const item = rows.find((r) => String(r?.id) === String(queueId)) || rows[0]
      if (!item) {
        return {
          success: true,
          filecode,
          embedUrl: '',
          progress: 5,
          status: 'queued',
          ready: false,
        }
      }

      const stNum = Number(item.status || 0)
      if (stNum === 4) {
        return {
          success: true,
          filecode: '',
          embedUrl: '',
          progress: 0,
          status: 'failed',
          ready: false,
          failed: true,
          error: item.status_note || 'VOE remote upload failed',
        }
      }

      if (stNum !== 3) {
        return {
          success: true,
          filecode,
          embedUrl: '',
          progress: Number(item.percent || (stNum === 2 ? 35 : 10)),
          status: stNum === 2 ? 'downloading' : item.status_note || 'queued',
          ready: false,
        }
      }

      const resolvedCode = cleanFilecode(item.file_code || fallbackCode || '')
      if (!resolvedCode) {
        return {
          success: true,
          filecode: '',
          embedUrl: '',
          progress: 0,
          status: 'failed',
          ready: false,
          failed: true,
          error: 'VOE completed without file_code',
        }
      }

      if (title) {
        await fetch(
          `${base}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedCode)}&title=${encodeURIComponent(title)}`,
          { cache: 'no-store' }
        ).catch(() => {})
      }

      const infoRes = await fetch(
        `${base}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedCode)}`,
        { signal: AbortSignal.timeout(5000), cache: 'no-store' }
      )
        .then((r) => r.json())
        .catch(() => null)
      const rawRes = infoRes?.result
      const infoItem = Array.isArray(rawRes) ? rawRes[0] : rawRes?.[resolvedCode] || rawRes

      return {
        success: true,
        filecode: resolvedCode,
        embedUrl: buildFullEmbedUrl(activeEmbedDomain, hostType, resolvedCode, infoItem, null, base),
        progress: 100,
        status: 'ready',
        ready: true,
      }
    }

    const infoRes = await fetch(
      `${base}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`,
      { signal: AbortSignal.timeout(5000), cache: 'no-store' }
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
      embedUrl: buildFullEmbedUrl(activeEmbedDomain, hostType, filecode, infoItem, null, base),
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

  const embedUrl = stillTransferring
    ? ''
    : buildFullEmbedUrl(activeEmbedDomain, hostType, resolvedCode, infoItem, statusItem, base)

  return {
    success: true,
    filecode: resolvedCode,
    embedUrl,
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

      const [apiRes, domRes] = await Promise.all([
        supabase
          .from('host_apis')
          .select('host_type, api_key, base_url, is_active')
          .eq('host_type', hostType)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle(),
        supabase
          .from('host_domains')
          .select('domain, host_type, is_active')
          .eq('host_type', hostType)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle(),
      ])

      const activeDomain = (domRes.data?.domain || '').trim().replace(/\/+$/, '')
      const statusData = await pollUploadStatus(hostType, filecode, title, apiRes.data, activeDomain)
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

    const apisByType = {}
    for (const api of apisRes.data || []) {
      const t = (api.host_type || '').toLowerCase()
      if (api.is_active && t) {
        if (!apisByType[t]) apisByType[t] = []
        apisByType[t].push(api)
      }
    }

    const servers = await Promise.all(
      urlList.map((url) => checkSingleServerStatus(url, knownHostnames, apisByType, false))
    )

    return NextResponse.json({ servers })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const body = await request.json()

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

      const apisByType = {}
      for (const api of apisRes.data || []) {
        const t = (api.host_type || '').toLowerCase()
        if (api.is_active && t) {
          if (!apisByType[t]) apisByType[t] = []
          apisByType[t].push(api)
        }
      }

      // Mass-query VOE codes in 1 request per API key to prevent VOE rate-limiting
      const uncachedVoeCodes = []
      for (const item of items) {
        const urls = String(item.video_url || '')
          .split(',')
          .map((u) => u.trim())
          .filter(Boolean)
        for (const u of urls) {
          if (detectHostType(u, knownHostnames) === 'voe') {
            const cands = extractFileCodeCandidates(u)
            const primary = cands[0]
            if (primary) {
              const cached = !force ? statusCache.get(`v2:voe:${primary}`) : null
              if (!cached || Date.now() - cached.ts >= STATUS_CACHE_TTL_MS) {
                uncachedVoeCodes.push(primary)
              }
            }
          }
        }
      }

      const precheckedVoeMap = await batchQueryVoeCodes(uncachedVoeCodes, apisByType.voe || [])

      const results = {}
      await Promise.all(
        items.map(async (item) => {
          const urls = String(item.video_url || '')
            .split(',')
            .map((u) => u.trim())
            .filter(Boolean)

          const servers = await Promise.all(
            urls.map((u) =>
              checkSingleServerStatus(u, knownHostnames, apisByType, !force, {
                skipEmbedVerifyOnActive: true,
                precheckedVoeMap,
              })
            )
          )
          results[item.id] = servers
        })
      )

      return NextResponse.json({ results })
    }

    if (body.action === 'save_embed_url') {
      const { videoId, targetHostType, embedUrl } = body
      if (!videoId || !targetHostType || !embedUrl) {
        return NextResponse.json({ error: 'Missing videoId, targetHostType, or embedUrl' }, { status: 400 })
      }
      const { data: domainRows } = await supabase.from('host_domains').select('domain, host_type')
      const knownHostnames = {}
      for (const row of domainRows || []) {
        try {
          const host = new URL((row.domain || '').trim()).hostname.toLowerCase()
          knownHostnames[host] = (row.host_type || '').toLowerCase()
          knownHostnames[host.replace(/^www\./, '')] = (row.host_type || '').toLowerCase()
        } catch {
          // ignore
        }
      }
      const updatedVideoUrl = await mergeAndSaveVideoUrl(
        videoId,
        String(targetHostType).toLowerCase().trim(),
        String(embedUrl).trim(),
        knownHostnames
      )
      return NextResponse.json({ success: true, updatedVideoUrl })
    }

    const {
      videoId,
      activeUrl = '',
      sourceUrls = '',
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
      const candidateSources = Array.from(
        new Set(
          [
            ...String(sourceUrls || '')
              .split(',')
              .map((u) => u.trim())
              .filter(Boolean),
            activeUrl.trim(),
          ].filter(Boolean)
        )
      )

      if (candidateSources.length === 0) {
        return NextResponse.json(
          { needsRunner: true, error: 'No active source URL found.' },
          { status: 422 }
        )
      }

      if (cleanTarget === 'voe' || cleanTarget === 'vidara') {
        return NextResponse.json(
          {
            needsRunner: true,
            error: `${cleanTarget.toUpperCase()} requires GitHub Runner download & upload.`,
          },
          { status: 422 }
        )
      }

      const orderedSources = candidateSources
        .map((url) => ({
          url,
          hostType: detectHostType(url, knownHostnames) || cleanSource,
        }))
        .sort((a, b) => {
          if (cleanTarget === 'filehost') {
            const rank = (t) => (t === 'voe' ? 0 : t === 'vidara' ? 1 : t === 'filehost' ? 9 : 2)
            return rank(a.hostType) - rank(b.hostType)
          }
          return 0
        })

      for (const src of orderedSources) {
        if (src.hostType === cleanTarget) continue
        const extracted = await tryExtractRawStreamUrl(
          src.url,
          src.hostType,
          apiByType[src.hostType],
          cleanTarget
        )
        if (extracted) {
          rawMediaUrl = extracted
          break
        }
      }

      if (!rawMediaUrl) {
        return NextResponse.json(
          {
            needsRunner: true,
            error: `Could not auto-extract non-locked raw link for ${cleanTarget.toUpperCase()}.`,
          },
          { status: 422 }
        )
      }
    }

    const baseUrl = targetApi.base_url.replace(/\/+$/, '')
    const key = targetApi.api_key.trim()
    const embedDomain = (
      activeDomainsByType[cleanTarget] ||
      deriveFallbackDomain(cleanTarget, baseUrl)
    ).replace(/\/+$/, '')

    let uploadRes = null
    let newFilecode = ''
    let infoObj = null

    if (cleanTarget === 'vidara') {
      const endpoint = `${baseUrl}/upload/url?api_key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
      newFilecode = extractReturnedFilecode(uploadRes)

      if (newFilecode && title.trim()) {
        await fetch(
          `${baseUrl}/video/rename?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(newFilecode)}&title=${encodeURIComponent(title.trim())}`,
          { cache: 'no-store' }
        ).catch(() => {})
      }
    } else if (cleanTarget === 'byse') {
      const endpoint = `${baseUrl}/remote/add?key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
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
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
      const queueId = uploadRes?.result?.queueID || uploadRes?.result?.id || uploadRes?.id
      const realCode = extractReturnedFilecode(uploadRes, true)

      if (queueId) {
        return NextResponse.json({
          success: true,
          pendingTransfer: true,
          targetHostType: cleanTarget,
          transferCode: `voequeue:${queueId}:${realCode || ''}`,
          usedMethod,
        })
      }

      if (!realCode) {
        return NextResponse.json(
          {
            needsRunner: true,
            error: uploadRes?.msg || uploadRes?.message || 'VOE rejected remote URL.',
          },
          { status: 422 }
        )
      }
      newFilecode = realCode
    } else if (cleanTarget === 'dood') {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}${
        title.trim() ? `&new_title=${encodeURIComponent(title.trim())}` : ''
      }`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
      newFilecode = extractReturnedFilecode(uploadRes)
    } else {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(rawMediaUrl)}${
        title.trim() ? `&new_title=${encodeURIComponent(title.trim())}` : ''
      }`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
      newFilecode = extractReturnedFilecode(uploadRes)

      if (newFilecode && isTransferCode(newFilecode)) {
        for (let attempt = 0; attempt < 2; attempt++) {
          const check = await pollUploadStatus(cleanTarget, newFilecode, title.trim(), targetApi, embedDomain)
          if (check.failed) {
            return NextResponse.json(
              { needsRunner: true, error: check.error || `${cleanTarget.toUpperCase()} remote transfer failed.` },
              { status: 422 }
            )
          }
          if (check.filecode && !isTransferCode(check.filecode)) {
            newFilecode = check.filecode
            infoObj = check.infoObj || null
            break
          }
          await new Promise((r) => setTimeout(r, 1500))
        }
      }
    }

    if (!newFilecode) {
      return NextResponse.json(
        {
          needsRunner: usedMethod === 'auto',
          error:
            uploadRes?.msg && uploadRes.msg !== 'OK'
              ? uploadRes.msg
              : uploadRes?.message || uploadRes?.error || `${cleanTarget.toUpperCase()} rejected remote URL.`,
        },
        { status: 422 }
      )
    }

    if (isTransferCode(newFilecode)) {
      return NextResponse.json({
        success: true,
        pendingTransfer: true,
        targetHostType: cleanTarget,
        transferCode: newFilecode,
        usedMethod,
      })
    }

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
        { needsRunner: true, error: `Could not build a valid embed URL for ${cleanTarget.toUpperCase()}.` },
        { status: 422 }
      )
    }

    let updatedVideoUrl = ''
    if (videoId) {
      updatedVideoUrl = await mergeAndSaveVideoUrl(videoId, cleanTarget, newEmbedUrl, knownHostnames)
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