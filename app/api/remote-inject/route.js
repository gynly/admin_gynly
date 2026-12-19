import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

const DEFAULT_DOMAINS = {
  vidara: 'https://vidara.so',
  byse: 'https://byse.sx',
  lulu: 'https://lulustream.com',
  voe: 'https://voe.sx',
  dood: 'https://dood.to',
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
  return null
}

function cleanFilecode(val) {
  if (!val) return ''
  let s = String(val).trim().split('?')[0]
  const lastHttp = s.lastIndexOf('http')
  if (lastHttp > 0) {
    s = s.slice(lastHttp)
  }
  const match = s.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/|\/embed\/)([a-zA-Z0-9_-]+)/i)
  if (match?.[1] && !match[1].startsWith('http')) {
    return match[1]
  }
  if (s.startsWith('http')) {
    const parts = s.split('/').filter(Boolean)
    return parts[parts.length - 1] || ''
  }
  return s
}

function formatDuration(raw, isVidara = false) {
  if (!raw) return ''
  if (typeof raw === 'string' && raw.includes(':')) return raw.trim()
  let num = Number(raw)
  if (!num || isNaN(num) || num <= 0) return ''
  if (isVidara && num < 300) {
    num = Math.round(num * 60)
  }
  const hrs = Math.floor(num / 3600)
  const mins = Math.floor((num % 3600) / 60)
  const secs = Math.floor(num % 60)
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function extractReturnedFilecode(res, excludeNumericId = false) {
  if (!res) return ''
  if (typeof res.result === 'string' && res.result.length >= 5) {
    return cleanFilecode(res.result)
  }
  if (typeof res.data === 'string' && res.data.length >= 5) {
    return cleanFilecode(res.data)
  }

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
      obj.new_file_code ||
      obj.result_file_code ||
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
    if (cleaned && cleaned.length >= 5) {
      return cleaned
    }
  }
  return ''
}

function pickBestMp4Variant(variants) {
  if (!Array.isArray(variants)) return ''
  const mp4s = variants
    .filter((v) => v?.url && (v.content_type === 'video/mp4' || v.url.includes('.mp4')))
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))
  return mp4s[0]?.url || variants[0]?.url || ''
}

async function resolveMediaUrl(inputUrl) {
  const cleanUrl = inputUrl.trim()
  if (!isSafePublicUrl(cleanUrl)) {
    throw new Error('Invalid or unsafe URL')
  }

  const lower = cleanUrl.toLowerCase()

  if (/\.(mp4|m3u8|webm|mov|mkv)(\?|$)/i.test(lower)) {
    return { directUrl: cleanUrl, title: '', thumbnail: '', sourceType: 'direct' }
  }

  const botHeaders = {
    'User-Agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
    Accept: 'application/json',
  }

  // 1. Twitter / X.com
  const xMatch = cleanUrl.match(/(?:twitter\.com|x\.com)\/([^/]+)\/status\/(\d+)/i)
  if (xMatch) {
    const [, username, tweetId] = xMatch

    for (const fxPath of [`${username}/status/${tweetId}`, `status/${tweetId}`]) {
      try {
        const fx = await fetch(`https://api.fxtwitter.com/${fxPath}`, {
          headers: botHeaders,
          cache: 'no-store',
        }).then((r) => r.json())

        const t = fx?.tweet
        const mediaHolder = t?.media || t?.quote?.media
        const vidObj =
          mediaHolder?.videos?.[0] ||
          mediaHolder?.all?.find((m) => m.type === 'video' || m.type === 'gif')

        if (vidObj?.url) {
          return {
            directUrl: vidObj.url,
            title: (t.text || `X Video ${tweetId}`).slice(0, 120),
            thumbnail: vidObj.thumbnail_url || '',
            sourceType: 'x.com',
          }
        }
      } catch {
        // try next
      }
    }

    try {
      const vx = await fetch(`https://api.vxtwitter.com/${username}/status/${tweetId}`, {
        headers: botHeaders,
        cache: 'no-store',
      }).then((r) => r.json())

      const ext =
        vx?.media_extended?.find((m) => m.type === 'video' || m.type === 'gif') ||
        vx?.qrt?.media_extended?.find((m) => m.type === 'video' || m.type === 'gif')

      const direct = ext?.url || vx?.mediaURLs?.[0] || vx?.qrt?.mediaURLs?.[0]
      if (direct && /\.(mp4|m3u8|webm)/i.test(direct)) {
        return {
          directUrl: direct,
          title: (vx.text || `X Video ${tweetId}`).slice(0, 120),
          thumbnail: ext?.thumbnail_url || '',
          sourceType: 'x.com',
        }
      }
    } catch {
      // try next
    }

    try {
      const syn = await fetch(
        `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=42`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, cache: 'no-store' }
      ).then((r) => r.json())

      const details = syn?.mediaDetails || syn?.quoted_tweet?.mediaDetails || []
      const vidMedia = details.find((m) => m.type === 'video' || m.type === 'animated_gif')
      const bestUrl = pickBestMp4Variant(vidMedia?.video_info?.variants)
      if (bestUrl) {
        return {
          directUrl: bestUrl,
          title: (syn.text || `X Video ${tweetId}`).slice(0, 120),
          thumbnail: vidMedia?.media_url_https || '',
          sourceType: 'x.com',
        }
      }
    } catch {
      // failed all layers
    }

    throw new Error('Could not extract MP4 from this X.com post (may be age-restricted, private, or photo-only).')
  }

  // 2. Reddit
  if (lower.includes('reddit.com/')) {
    try {
      const jsonUrl = `${cleanUrl.split('?')[0].replace(/\/$/, '')}.json`
      const rd = await fetch(jsonUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GAYNlyBot/1.0)' },
        cache: 'no-store',
      }).then((r) => r.json())

      const post = rd?.[0]?.data?.children?.[0]?.data
      const vidUrl =
        post?.secure_media?.reddit_video?.fallback_url ||
        post?.media?.reddit_video?.fallback_url ||
        post?.preview?.reddit_video_preview?.fallback_url
      if (vidUrl) {
        return {
          directUrl: vidUrl.replace(/&amp;/g, '&'),
          title: (post.title || 'Reddit Video').slice(0, 120),
          thumbnail: post.thumbnail?.startsWith('http') ? post.thumbnail : '',
          sourceType: 'reddit',
        }
      }
    } catch {
      // fail
    }
    throw new Error('Could not extract video from this Reddit post.')
  }

  // 3. Bluesky
  const bskyMatch = cleanUrl.match(/bsky\.app\/profile\/([^/]+)\/post\/([^/?#]+)/i)
  if (bskyMatch) {
    try {
      const [, handle, rkey] = bskyMatch
      const resolveRes = await fetch(
        `https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`,
        { cache: 'no-store' }
      ).then((r) => r.json())

      if (resolveRes?.did) {
        const uri = `at://${resolveRes.did}/app.bsky.feed.post/${rkey}`
        const thread = await fetch(
          `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(uri)}&depth=0`,
          { cache: 'no-store' }
        ).then((r) => r.json())

        const post = thread?.thread?.post
        const playlist = post?.embed?.playlist || post?.embed?.media?.playlist
        if (playlist) {
          return {
            directUrl: playlist,
            title: (post?.record?.text || 'Bluesky Video').slice(0, 120),
            thumbnail: post?.embed?.thumbnail || '',
            sourceType: 'bluesky',
          }
        }
      }
    } catch {
      // fail
    }
    throw new Error('Could not extract video from this Bluesky post.')
  }

  // 4. RedGIFs
  const rgMatch = cleanUrl.match(/redgifs\.com\/watch\/([a-zA-Z0-9_-]+)/i)
  if (rgMatch) {
    try {
      const gifId = rgMatch[1]
      const auth = await fetch('https://api.redgifs.com/v2/auth/temporary', {
        cache: 'no-store',
      }).then((r) => r.json())

      if (auth?.token) {
        const gif = await fetch(`https://api.redgifs.com/v2/gifs/${gifId}`, {
          headers: { Authorization: `Bearer ${auth.token}` },
          cache: 'no-store',
        }).then((r) => r.json())

        const hd = gif?.gif?.urls?.hd || gif?.gif?.urls?.sd
        if (hd) {
          return {
            directUrl: hd,
            title: (gif?.gif?.title || `RedGIFs ${gifId}`).slice(0, 120),
            thumbnail: gif?.gif?.urls?.thumbnail || '',
            sourceType: 'redgifs',
          }
        }
      }
    } catch {
      // fail
    }
    throw new Error('Could not extract video from RedGIFs link.')
  }

  // 5. Streamable
  const stMatch = cleanUrl.match(/streamable\.com\/([a-zA-Z0-9]+)/i)
  if (stMatch) {
    try {
      const st = await fetch(`https://api.streamable.com/videos/${stMatch[1]}`, {
        cache: 'no-store',
      }).then((r) => r.json())
      const mp4 = st?.files?.mp4?.url || st?.files?.['mp4-mobile']?.url
      if (mp4) {
        return {
          directUrl: mp4.startsWith('//') ? `https:${mp4}` : mp4,
          title: (st.title || `Streamable ${stMatch[1]}`).slice(0, 120),
          thumbnail: st.thumbnail_url
            ? st.thumbnail_url.startsWith('//')
              ? `https:${st.thumbnail_url}`
              : st.thumbnail_url
            : '',
          sourceType: 'streamable',
        }
      }
    } catch {
      // fail
    }
    throw new Error('Could not extract video from Streamable link.')
  }

  // 6. Generic Webpage Scraper
  const pageRes = await fetch(cleanUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    },
    cache: 'no-store',
  })
  const contentType = (pageRes.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('video/') || contentType.includes('mpegurl')) {
    return { directUrl: cleanUrl, title: '', thumbnail: '', sourceType: 'direct' }
  }

  if (contentType.includes('text/html')) {
    const html = await pageRes.text()
    const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
    const ogThumbMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
    const ogVideoMatch =
      html.match(/<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+name=["']twitter:player:stream["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<source[^>]+src=["']([^"']+\.(?:mp4|m3u8)[^"']*)["']/i) ||
      html.match(/(https?:\/\/[^\s"'<>\\]+\.(?:mp4|m3u8)(?:\?[^\s"'<>\\]*)?)/i)

    if (ogVideoMatch?.[1]) {
      return {
        directUrl: ogVideoMatch[1].replace(/&amp;/g, '&'),
        title: (ogTitleMatch?.[1] || '').slice(0, 120),
        thumbnail: ogThumbMatch?.[1] || '',
        sourceType: 'webpage',
      }
    }

    throw new Error('No direct video stream found on that webpage.')
  }

  return { directUrl: cleanUrl, title: '', thumbnail: '', sourceType: 'raw' }
}

async function getActiveDomain(hostType) {
  const { data } = await supabase
    .from('host_domains')
    .select('domain')
    .eq('host_type', hostType)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle()

  if (data?.domain) {
    return data.domain.trim().replace(/\/+$/, '')
  }
  return ''
}

function buildEmbedUrl(embedDomain, hostType, filecode, infoObj = null, uploadRes = null, baseUrl = '') {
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
      obj.final_file_code || obj.new_file_code || obj.result_file_code || obj.file_code || obj.fileCode || obj.filecode || obj.code || pureCode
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

async function resolveCustomHostState(baseUrl, key, hostType, rawCode) {
  const startCode = cleanFilecode(rawCode)
  const transferOnly = isTransferCode(startCode)

  let infoItem = null
  let statusItem = null
  let encItem = null

  if (transferOnly) {
    // Only hit /urlupload/status for ru... transfer codes (avoid useless /file/info calls that cause 429)
    const statusResp = await fetch(
      `${baseUrl}/urlupload/status?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(startCode)}`,
      { signal: AbortSignal.timeout(5000), cache: 'no-store' }
    ).catch(() => null)

    if (statusResp?.status === 429) {
      return { resolvedCode: startCode, infoItem: null, statusItem: null, encItem: null, rateLimited: true }
    }

    const statusRes = statusResp ? await statusResp.json().catch(() => null) : null
    if (Number(statusRes?.status) === 429) {
      return { resolvedCode: startCode, infoItem: null, statusItem: null, encItem: null, rateLimited: true }
    }

    statusItem = unwrapItem(statusRes, startCode)

    // Only call /urlupload/list if /urlupload/status did not already resolve the final filecode
    const hasResolvedFromStatus = [
      statusItem?.final_file_code,
      statusItem?.new_file_code,
      statusItem?.result_file_code,
      statusItem?.file_code,
      statusItem?.filecode,
      statusItem?.code,
      cleanFilecode(statusItem?.protected_embed || statusItem?.embed_url || statusItem?.link || statusItem?.url || ''),
    ]
      .map((c) => cleanFilecode(c))
      .some((c) => c && !isTransferCode(c) && c.length >= 5)

    if (!hasResolvedFromStatus) {
      const listResp = await fetch(`${baseUrl}/urlupload/list?key=${encodeURIComponent(key)}`, {
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      }).catch(() => null)

      if (listResp?.status === 429) {
        return { resolvedCode: startCode, infoItem: null, statusItem, encItem: null, rateLimited: true }
      }

      const listRes = listResp ? await listResp.json().catch(() => null) : null
      if (Number(listRes?.status) === 429) {
        return { resolvedCode: startCode, infoItem: null, statusItem, encItem: null, rateLimited: true }
      }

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
  } else {
    const [infoResp, encResp] = await Promise.all([
      fetch(`${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(startCode)}`, {
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      }).catch(() => null),
      hostType !== 'dood'
        ? fetch(`${baseUrl}/file/encodings?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(startCode)}`, {
            signal: AbortSignal.timeout(5000),
            cache: 'no-store',
          }).catch(() => null)
        : Promise.resolve(null),
    ])

    if (infoResp?.status === 429 || encResp?.status === 429) {
      return { resolvedCode: startCode, infoItem: null, statusItem: null, encItem: null, rateLimited: true }
    }

    const infoRes = infoResp ? await infoResp.json().catch(() => null) : null
    const encRes = encResp ? await encResp.json().catch(() => null) : null
    if (Number(infoRes?.status) === 429) {
      return { resolvedCode: startCode, infoItem: null, statusItem: null, encItem: null, rateLimited: true }
    }

    infoItem = unwrapItem(infoRes, startCode)
    encItem = unwrapItem(encRes, startCode)
  }

  let resolvedCode = startCode
  const candidateCodes = [
    statusItem?.final_file_code,
    statusItem?.new_file_code,
    statusItem?.result_file_code,
    infoItem?.final_file_code,
    infoItem?.file_code,
    infoItem?.fileCode,
    infoItem?.filecode,
    infoItem?.code,
    cleanFilecode(infoItem?.protected_embed || infoItem?.embed_url || ''),
    statusItem?.file_code,
    statusItem?.fileCode,
    statusItem?.filecode,
    statusItem?.code,
    cleanFilecode(statusItem?.protected_embed || statusItem?.embed_url || statusItem?.link || statusItem?.url || ''),
  ]
    .map((c) => cleanFilecode(c))
    .filter(Boolean)

  const nonTransferHit = candidateCodes.find((c) => !isTransferCode(c) && c.length >= 5)
  if (nonTransferHit) {
    resolvedCode = nonTransferHit
  }

  if (resolvedCode && resolvedCode !== startCode && !isTransferCode(resolvedCode)) {
    const freshInfo = await fetch(
      `${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedCode)}`,
      { signal: AbortSignal.timeout(5000), cache: 'no-store' }
    )
      .then((r) => r.json())
      .catch(() => null)

    const freshItem = unwrapItem(freshInfo, resolvedCode)
    if (freshItem && (freshItem.file_code || freshItem.fileCode || freshItem.title || freshItem.protected_embed || freshItem.length)) {
      infoItem = freshItem
    }
  }

  return {
    resolvedCode,
    infoItem,
    statusItem,
    encItem,
    rateLimited: false,
  }
}

// STATUS POLLING + POST-UPLOAD RENAME / MOVE / THUMBNAIL & DURATION SYNC
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const apiId = searchParams.get('apiId')
    const rawCode = searchParams.get('filecode') || ''
    const title = searchParams.get('title') || ''
    const fldId = searchParams.get('fldId') || '0'
    const needsRename = searchParams.get('needsRename') === '1'
    const hasCustomRenameTarget = Boolean(title && title !== 'Remote Video')

    if (!apiId || !rawCode) {
      return NextResponse.json({ error: 'Missing apiId or filecode' }, { status: 400 })
    }

    const { data: apiRow } = await supabase
      .from('host_apis')
      .select('*')
      .eq('id', apiId)
      .single()

    if (!apiRow) {
      return NextResponse.json({ error: 'API credential not found' }, { status: 404 })
    }

    const hostType = apiRow.host_type.toLowerCase()
    const baseUrl = apiRow.base_url.replace(/\/+$/, '')
    const key = apiRow.api_key.trim()
    const embedDomain = await getActiveDomain(hostType)

    if (hostType === 'vidara') {
      const filecode = cleanFilecode(rawCode)
      const [statusRes, infoRes] = await Promise.all([
        fetch(`${baseUrl}/video/status?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`, { cache: 'no-store' })
          .then((r) => r.json())
          .catch(() => null),
        fetch(`${baseUrl}/video/info?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`, { cache: 'no-store' })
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
        String(statusText).toLowerCase() === 'completed' ||
        String(statusText).toLowerCase() === 'ready' ||
        (hasSize && (statusRes?.result?.encodings === null || statusRes?.data?.encodings === null))

      let renamed = !hasCustomRenameTarget
      if (needsRename && hasCustomRenameTarget && (hasSize || ready)) {
        const renRes = await fetch(
          `${baseUrl}/video/rename?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}&title=${encodeURIComponent(title)}`,
          { cache: 'no-store' }
        ).then((r) => r.json()).catch(() => null)

        if (renRes?.status === 200 || renRes?.msg === 'OK') renamed = true

        if (fldId && fldId !== '0') {
          await fetch(
            `${baseUrl}/video/move?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`,
            { cache: 'no-store' }
          ).catch(() => {})
        }
      }

      let cleanThumb =
        infoObj?.player_img ||
        infoObj?.thumbnail ||
        infoObj?.splash_img ||
        infoObj?.single_img ||
        ''
      let cleanDur = formatDuration(
        infoObj?.video_length || infoObj?.length || infoObj?.duration || infoObj?.file_length,
        true
      )

      if (ready && (!cleanThumb || !cleanDur)) {
        const streamOrigin = embedDomain || 'https://vidara.so'
        const streamRes = await fetch(`${streamOrigin}/api/stream`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0',
            Referer: `${streamOrigin}/e/${filecode}`,
          },
          body: JSON.stringify({ filecode, device: 'web', codecs: [] }),
          signal: AbortSignal.timeout(3000),
          cache: 'no-store',
        }).then((r) => r.json()).catch(() => null)

        if (streamRes) {
          if (!cleanThumb && streamRes.thumbnail) cleanThumb = streamRes.thumbnail
          if (!cleanDur && (streamRes.duration || streamRes.length || streamRes.video_length)) {
            cleanDur = formatDuration(
              streamRes.duration || streamRes.length || streamRes.video_length,
              false
            )
          }
        }
      }

      return NextResponse.json({
        success: true,
        filecode,
        progress: ready ? 100 : progress,
        status: statusText,
        ready,
        renamed,
        thumbnail: cleanThumb,
        duration: cleanDur,
        embedUrl: buildEmbedUrl(embedDomain, hostType, filecode, infoObj, null, baseUrl),
      })
    }

    if (hostType === 'byse') {
      const filecode = cleanFilecode(rawCode)
      const [remRes, encRes, infoRes] = await Promise.all([
        fetch(`${baseUrl}/remote/status?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`, { cache: 'no-store' })
          .then((r) => r.json())
          .catch(() => null),
        fetch(`${baseUrl}/encoding/status?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`, { cache: 'no-store' })
          .then((r) => r.json())
          .catch(() => null),
        fetch(`${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`, { cache: 'no-store' })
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
        encStatus === 'finished' ||
        encStatus === 'completed' ||
        encStatus === 'ready' ||
        remStatus === 'finished' ||
        remStatus === 'completed'

      let renamed = !hasCustomRenameTarget
      if (needsRename && hasCustomRenameTarget && (fileExists || ready)) {
        const editRes = await fetch(
          `${baseUrl}/file/edit?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&file_title=${encodeURIComponent(title)}&title=${encodeURIComponent(title)}`,
          { cache: 'no-store' }
        ).then((r) => r.json()).catch(() => null)

        if (editRes?.status === 200 || editRes?.msg === 'OK') {
          renamed = true
        } else {
          const renRes = await fetch(
            `${baseUrl}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&title=${encodeURIComponent(title)}`,
            { cache: 'no-store' }
          ).then((r) => r.json()).catch(() => null)
          if (renRes?.status === 200 || renRes?.msg === 'OK') renamed = true
        }

        if (fldId && fldId !== '0') {
          await fetch(
            `${baseUrl}/file/move?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`,
            { cache: 'no-store' }
          ).catch(() => {})
        }
      }

      return NextResponse.json({
        success: true,
        filecode,
        progress: ready ? 100 : progress,
        status: statusText,
        ready,
        renamed,
        thumbnail: infoItem?.file_splash_image || infoItem?.file_single_img || '',
        duration: formatDuration(infoItem?.file_length || infoItem?.length, false),
        embedUrl: buildEmbedUrl(embedDomain, hostType, filecode, infoItem, remItem, baseUrl),
      })
    }

    if (hostType === 'voe') {
      let resolvedFilecode = rawCode.startsWith('queue:') ? '' : cleanFilecode(rawCode)
      let queueProgress = 0
      let queueStatus = 'queued'

      if (rawCode.startsWith('queue:')) {
        const queueId = rawCode.replace('queue:', '').trim()
        const listRes = await fetch(
          `${baseUrl}/upload/url/list?key=${encodeURIComponent(key)}&id=${encodeURIComponent(queueId)}`,
          { cache: 'no-store' }
        ).then((r) => r.json()).catch(() => null)

        const listRows =
          listRes?.list?.data ||
          listRes?.result?.data ||
          (Array.isArray(listRes?.result) ? listRes.result : []) ||
          (Array.isArray(listRes?.list) ? listRes.list : []) ||
          []

        const item = listRows.find((r) => String(r?.id) === queueId) || listRows[0]
        if (item) {
          queueProgress = Number(item.percent || 0)
          const stNum = Number(item.status || 0)
          queueStatus =
            stNum === 3
              ? 'ready'
              : stNum === 4
              ? 'error'
              : stNum === 2
              ? 'downloading'
              : item.status_note || 'queued'
          if (item.file_code) resolvedFilecode = cleanFilecode(item.file_code)
        }
      }

      if (!resolvedFilecode) {
        return NextResponse.json({
          success: true,
          progress: queueProgress,
          status: queueStatus,
          ready: false,
          renamed: false,
        })
      }

      const infoRes = await fetch(
        `${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedFilecode)}`,
        { cache: 'no-store' }
      ).then((r) => r.json()).catch(() => null)

      const rawRes = infoRes?.result
      const infoItem = Array.isArray(rawRes)
        ? rawRes[0]
        : rawRes?.[resolvedFilecode] || rawRes

      const hasInfo = Boolean(infoItem && (infoItem.file_code || infoItem.fileCode || infoItem.title || Number(infoItem.length || 0) > 0))
      const ready = Boolean(hasInfo && (Number(infoItem?.length || 0) > 0 || queueStatus === 'ready'))

      let renamed = !hasCustomRenameTarget
      if (needsRename && hasCustomRenameTarget && hasInfo) {
        const renRes = await fetch(
          `${baseUrl}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedFilecode)}&title=${encodeURIComponent(title)}`,
          { cache: 'no-store' }
        ).then((r) => r.json()).catch(() => null)
        if (renRes?.status === 200 || renRes?.msg === 'OK') renamed = true

        if (fldId && fldId !== '0') {
          await fetch(
            `${baseUrl}/file/set_folder?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedFilecode)}&fld_id=${encodeURIComponent(fldId)}`,
            { cache: 'no-store' }
          ).catch(() => {})
        }
      }

      return NextResponse.json({
        success: true,
        filecode: resolvedFilecode,
        progress: ready ? 100 : Math.max(queueProgress, hasInfo ? 90 : 15),
        status: ready ? 'ready' : queueStatus,
        ready,
        renamed,
        thumbnail: infoItem?.single_img || infoItem?.splash_img || '',
        duration: formatDuration(infoItem?.length || infoItem?.file_length, false),
        embedUrl: buildEmbedUrl(embedDomain, hostType, resolvedFilecode, infoItem, null, baseUrl),
      })
    }

    // DoodStream, LuluStream, FileHost & Custom XFS Hosts
    const { resolvedCode, infoItem, statusItem, encItem, rateLimited } = await resolveCustomHostState(
      baseUrl,
      key,
      hostType,
      rawCode
    )

    if (rateLimited) {
      return NextResponse.json({
        success: true,
        filecode: resolvedCode,
        rateLimited: true,
        status: 'rate-limited (backing off)',
        ready: false,
        renamed: false,
      })
    }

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

    let renamed = !hasCustomRenameTarget
    if (needsRename && hasCustomRenameTarget && !stillTransferring && (ready || infoItem?.file_code || infoItem?.fileCode)) {
      const renRes = await fetch(
        `${baseUrl}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedCode)}&title=${encodeURIComponent(title)}`,
        { cache: 'no-store' }
      ).then((r) => r.json()).catch(() => null)
      if (renRes?.status === 200 || renRes?.msg === 'OK') renamed = true

      if (fldId && fldId !== '0') {
        await fetch(
          `${baseUrl}/file/move?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(resolvedCode)}&fld_id=${encodeURIComponent(fldId)}`,
          { cache: 'no-store' }
        ).catch(() => {})
      }
    }

    const finalEmbedUrl = stillTransferring
      ? ''
      : buildEmbedUrl(embedDomain, hostType, resolvedCode, infoItem, statusItem, baseUrl)

    return NextResponse.json({
      success: true,
      filecode: resolvedCode,
      progress: ready ? 100 : progress,
      status: statusText,
      ready,
      failed,
      rateLimited: false,
      error: failed ? statusItem?.error || statusItem?.msg || 'Remote upload failed on host' : undefined,
      renamed,
      thumbnail: infoItem?.single_img || infoItem?.splash_img || infoItem?.thumbnail || '',
      duration: formatDuration(infoItem?.length || infoItem?.file_length, false),
      embedUrl: finalEmbedUrl,
    })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

// DIRECT HOST REMOTE UPLOAD (0 MB Vercel Video Traffic!)
export async function POST(request) {
  try {
    const body = await request.json()
    const { url, apiId, fldId = '0', customTitle = '' } = body

    if (!url || !apiId) {
      return NextResponse.json({ error: 'URL and Target Host API are required' }, { status: 400 })
    }

    const { data: apiRow, error: apiErr } = await supabase
      .from('host_apis')
      .select('*')
      .eq('id', apiId)
      .single()

    if (apiErr || !apiRow) {
      return NextResponse.json({ error: 'Target Host API not found' }, { status: 404 })
    }

    const resolved = await resolveMediaUrl(url)
    const finalTitle = (customTitle || resolved.title || 'Remote Video').trim()
    const targetMediaUrl = resolved.directUrl

    const hostType = apiRow.host_type.toLowerCase()
    const baseUrl = apiRow.base_url.replace(/\/+$/, '')
    const key = apiRow.api_key.trim()
    const embedDomain = await getActiveDomain(hostType)

    let uploadRes = null
    let filecode = ''
    let embedUrl = ''

    if (hostType === 'vidara') {
      const endpoint = `${baseUrl}/upload/url?api_key=${encodeURIComponent(key)}&url=${encodeURIComponent(targetMediaUrl)}`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      filecode = extractReturnedFilecode(uploadRes)

      if (filecode) {
        if (finalTitle && finalTitle !== 'Remote Video') {
          await fetch(
            `${baseUrl}/video/rename?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}&title=${encodeURIComponent(finalTitle)}`,
            { cache: 'no-store' }
          ).catch(() => {})
        }
        if (fldId && fldId !== '0') {
          await fetch(
            `${baseUrl}/video/move?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`,
            { cache: 'no-store' }
          ).catch(() => {})
        }
        embedUrl = buildEmbedUrl(embedDomain, hostType, filecode, null, uploadRes, baseUrl)
      }
    } else if (hostType === 'byse') {
      const endpoint = `${baseUrl}/remote/add?key=${encodeURIComponent(key)}&url=${encodeURIComponent(targetMediaUrl)}${
        fldId && fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      filecode = extractReturnedFilecode(uploadRes)
      if (filecode) {
        const infoRes = await fetch(
          `${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`,
          { cache: 'no-store' }
        ).then((r) => r.json()).catch(() => null)
        const infoItem = Array.isArray(infoRes?.result) ? infoRes.result[0] : infoRes?.result
        embedUrl = buildEmbedUrl(embedDomain, hostType, filecode, infoItem, uploadRes, baseUrl)
      }
    } else if (hostType === 'voe') {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(targetMediaUrl)}${
        fldId && fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      const realCode = extractReturnedFilecode(uploadRes, true)
      if (realCode) {
        filecode = realCode
        embedUrl = buildEmbedUrl(embedDomain, hostType, realCode, null, uploadRes, baseUrl)
        if (finalTitle && finalTitle !== 'Remote Video') {
          await fetch(
            `${baseUrl}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(realCode)}&title=${encodeURIComponent(finalTitle)}`,
            { cache: 'no-store' }
          ).catch(() => {})
        }
      } else {
        const queueId = uploadRes?.result?.id || uploadRes?.id
        if (queueId) {
          filecode = `queue:${queueId}`
        }
      }
    } else if (hostType === 'dood') {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(targetMediaUrl)}${
        fldId && fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }${finalTitle && finalTitle !== 'Remote Video' ? `&new_title=${encodeURIComponent(finalTitle)}` : ''}`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      filecode = extractReturnedFilecode(uploadRes)
      if (filecode && !isTransferCode(filecode)) {
        embedUrl = buildEmbedUrl(embedDomain, hostType, filecode, null, uploadRes, baseUrl)
      }
    } else {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(targetMediaUrl)}${
        fldId && fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }${finalTitle && finalTitle !== 'Remote Video' ? `&new_title=${encodeURIComponent(finalTitle)}` : ''}`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      filecode = extractReturnedFilecode(uploadRes)

      if (filecode) {
        if (isTransferCode(filecode)) {
          const check = await resolveCustomHostState(baseUrl, key, hostType, filecode).catch(() => null)
          if (check?.resolvedCode && !isTransferCode(check.resolvedCode)) {
            filecode = check.resolvedCode
            embedUrl = buildEmbedUrl(
              embedDomain,
              hostType,
              filecode,
              check.infoItem,
              uploadRes,
              baseUrl
            )
          }
        } else {
          embedUrl = buildEmbedUrl(embedDomain, hostType, filecode, null, uploadRes, baseUrl)
        }
      }
    }

    if (!filecode) {
      return NextResponse.json(
        {
          error:
            uploadRes?.msg && uploadRes.msg !== 'OK'
              ? uploadRes.msg
              : uploadRes?.message || uploadRes?.error || 'Host did not return a filecode',
          debug: { resolvedUrl: targetMediaUrl, urlUploadRes: uploadRes },
        },
        { status: 400 }
      )
    }

    return NextResponse.json({
      success: true,
      hostType,
      hostLabel: apiRow.label,
      filecode,
      embedUrl,
      title: finalTitle,
      thumbnail: resolved.thumbnail,
      sourceType: resolved.sourceType,
      resolvedUrl: targetMediaUrl,
    })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}