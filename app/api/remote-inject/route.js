import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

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

function cleanFilecode(val) {
  if (!val) return ''
  let s = String(val).trim().split('?')[0]
  const lastHttp = s.lastIndexOf('http')
  if (lastHttp > 0) {
    s = s.slice(lastHttp)
  }
  const match = s.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/)([a-zA-Z0-9_-]+)/i)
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

function extractReturnedFilecode(res) {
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
    Array.isArray(res.files) ? res.files[0] : res.files,
    res,
  ]

  for (const obj of candidates) {
    if (!obj || typeof obj !== 'object') continue
    const rawVal = obj.filecode || obj.file_code || obj.code || obj.video_code || obj.id || obj.link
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

function buildEmbedUrl(embedDomain, hostType, filecode, infoObj = null) {
  const pureCode = cleanFilecode(filecode)
  const fallbackDom =
    hostType === 'vidara'
      ? 'https://vidara.so'
      : hostType === 'byse'
      ? 'https://byse.sx'
      : 'https://lulustream.com'
  const cleanDomain = (embedDomain || fallbackDom).replace(/\/+$/, '')

  if (infoObj) {
    const rawHostUrl = infoObj.embed_url || infoObj.player_url || infoObj.link || ''
    if (rawHostUrl) {
      try {
        const parsed = new URL(rawHostUrl)
        if (
          parsed.pathname &&
          pureCode &&
          parsed.pathname.includes(pureCode) &&
          !parsed.pathname.includes('http')
        ) {
          return `${cleanDomain}${parsed.pathname}`
        }
      } catch {
        // fallback below
      }
    }
  }
  return `${cleanDomain}/e/${pureCode}`
}

// STATUS POLLING + POST-UPLOAD RENAME / MOVE / THUMBNAIL & DURATION SYNC
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const apiId = searchParams.get('apiId')
    const rawCode = searchParams.get('filecode')
    const filecode = cleanFilecode(rawCode)
    const title = searchParams.get('title') || ''
    const fldId = searchParams.get('fldId') || '0'
    const needsRename = searchParams.get('needsRename') === '1'

    if (!apiId || !filecode) {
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

      let renamed = false
      if (needsRename && title && title !== 'Remote Video' && (hasSize || ready)) {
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

      const embedUrl = buildEmbedUrl(embedDomain, hostType, filecode, infoObj)

      return NextResponse.json({
        success: true,
        progress: ready ? 100 : progress,
        status: statusText,
        ready,
        renamed,
        thumbnail: cleanThumb,
        duration: cleanDur,
        embedUrl,
      })
    }

    if (hostType === 'byse') {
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

      let renamed = false
      if (needsRename && title && title !== 'Remote Video' && (fileExists || ready)) {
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
          if (renRes?.status === 200 || renRes?.msg === 'OK') {
            renamed = true
          }
        }

        if (fldId && fldId !== '0') {
          await fetch(
            `${baseUrl}/file/move?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`,
            { cache: 'no-store' }
          ).catch(() => {})
        }
      }

      const embedUrl = buildEmbedUrl(embedDomain, hostType, filecode, infoItem)
      const byseThumb = infoItem?.file_splash_image || infoItem?.file_single_img || ''
      const byseDur = formatDuration(infoItem?.file_length || infoItem?.length, false)

      return NextResponse.json({
        success: true,
        progress: ready ? 100 : progress,
        status: statusText,
        ready,
        renamed,
        thumbnail: byseThumb,
        duration: byseDur,
        embedUrl,
      })
    }

    // LuluStream
    const encRes = await fetch(
      `${baseUrl}/file/encodings?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`,
      { cache: 'no-store' }
    ).then((r) => r.json()).catch(() => null)

    const encItem = Array.isArray(encRes?.result) ? encRes.result[0] : encRes?.result
    const progress = Number(encItem?.progress || 0)
    const statusText = encItem?.status || 'processing'
    const ready = progress >= 100 || String(statusText).toLowerCase() === 'completed'

    return NextResponse.json({
      success: true,
      progress: ready ? 100 : progress,
      status: statusText,
      ready,
      renamed: false,
      embedUrl: buildEmbedUrl(embedDomain, hostType, filecode),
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
      }
    } else if (hostType === 'byse') {
      const endpoint = `${baseUrl}/remote/add?key=${encodeURIComponent(key)}&url=${encodeURIComponent(targetMediaUrl)}${
        fldId && fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      filecode = extractReturnedFilecode(uploadRes)
    } else {
      const endpoint = `${baseUrl}/upload/url?key=${encodeURIComponent(key)}&url=${encodeURIComponent(targetMediaUrl)}${
        fldId && fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
      uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      filecode = extractReturnedFilecode(uploadRes)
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
      embedUrl: buildEmbedUrl(embedDomain, hostType, filecode),
      title: finalTitle,
      thumbnail: resolved.thumbnail,
      sourceType: resolved.sourceType,
      resolvedUrl: targetMediaUrl,
    })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}