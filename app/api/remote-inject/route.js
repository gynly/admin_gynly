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

function sanitizeFilename(name) {
  const cleaned = (name || 'video')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80)
  return `${cleaned || 'video'}.mp4`
}

function extractReturnedFilecode(res) {
  if (!res) return ''
  if (typeof res.result === 'string' && res.result.length > 3 && !res.result.startsWith('http')) {
    return res.result.trim()
  }
  if (Array.isArray(res.result) && res.result[0]) {
    return (
      res.result[0].filecode ||
      res.result[0].file_code ||
      res.result[0].code ||
      res.result[0].id ||
      ''
    )
  }
  if (Array.isArray(res.files) && res.files[0]) {
    return res.files[0].filecode || res.files[0].file_code || res.files[0].code || ''
  }
  return (
    res?.result?.filecode ||
    res?.result?.file_code ||
    res?.result?.code ||
    res?.result?.video_code ||
    res?.result?.id ||
    res?.filecode ||
    res?.file_code ||
    ''
  )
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

  // Twitter / X.com
  const xMatch = cleanUrl.match(/(?:twitter\.com|x\.com)\/[^/]+\/status\/(\d+)/i)
  if (xMatch) {
    const tweetId = xMatch[1]
    try {
      const fx = await fetch(`https://api.fxtwitter.com/status/${tweetId}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store',
      }).then((r) => r.json())

      const video = fx?.tweet?.media?.videos?.[0]
      if (video?.url) {
        return {
          directUrl: video.url,
          title: (fx.tweet.text || `X Video ${tweetId}`).slice(0, 120),
          thumbnail: video.thumbnail_url || '',
          sourceType: 'x.com',
        }
      }
    } catch {
      // fallback
    }

    try {
      const vx = await fetch(`https://api.vxtwitter.com/Twitter/status/${tweetId}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store',
      }).then((r) => r.json())

      const media = vx?.media_extended?.find((m) => m.type === 'video' || m.type === 'gif')
      if (media?.url) {
        return {
          directUrl: media.url,
          title: (vx.text || `X Video ${tweetId}`).slice(0, 120),
          thumbnail: media.thumbnail_url || '',
          sourceType: 'x.com',
        }
      }
    } catch {
      // fallback
    }
  }

  // Reddit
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
      // fallback
    }
  }

  // Bluesky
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
      // fallback
    }
  }

  // RedGIFs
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
      // fallback
    }
  }

  // Streamable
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
      // fallback
    }
  }

  // Generic Webpage OpenGraph / HTML5 Video Scraper
  try {
    const pageRes = await fetch(cleanUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
      },
      cache: 'no-store',
    })
    const contentType = pageRes.headers.get('content-type') || ''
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
    }
  } catch {
    // pass raw url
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

  return (data?.domain || DEFAULT_DOMAINS[hostType] || 'https://vidara.so').replace(/\/+$/, '')
}

async function uploadToVidaraViaRelay(baseUrl, apiKey, targetMediaUrl, finalTitle, fldId) {
  if (targetMediaUrl.toLowerCase().includes('.m3u8')) {
    return { error: 'HLS .m3u8 skipped for binary relay' }
  }

  const MAX_BYTES = 45 * 1024 * 1024
  const serverInfo = await fetch(
    `${baseUrl}/upload/server?api_key=${encodeURIComponent(apiKey)}`,
    { cache: 'no-store' }
  ).then((r) => r.json())

  const uploadServer =
    serverInfo?.result?.upload_server ||
    serverInfo?.result?.url ||
    serverInfo?.upload_server ||
    (typeof serverInfo?.result === 'string' ? serverInfo.result : '')

  if (!uploadServer) {
    return { error: 'No upload_server returned', serverInfo }
  }

  const mediaRes = await fetch(targetMediaUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    cache: 'no-store',
  })

  if (!mediaRes.ok) {
    return { error: `Failed to download source (${mediaRes.status})` }
  }

  const arrayBuffer = await mediaRes.arrayBuffer()
  if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_BYTES) {
    return { error: `File size ${arrayBuffer.byteLength} bytes out of relay bounds` }
  }

  const formData = new FormData()
  formData.append('key', apiKey)
  formData.append('api_key', apiKey)
  if (fldId && fldId !== '0') {
    formData.append('fld_id', String(fldId))
  }
  const filename = sanitizeFilename(finalTitle)
  formData.append('file', new Blob([arrayBuffer], { type: 'video/mp4' }), filename)

  const postRes = await fetch(uploadServer, {
    method: 'POST',
    body: formData,
  })
  const rawText = await postRes.text()
  let uploadJson = null
  try {
    uploadJson = JSON.parse(rawText)
  } catch {
    return { error: `Relay upload server HTTP ${postRes.status}`, rawText: rawText.slice(0, 300) }
  }

  const code = extractReturnedFilecode(uploadJson)
  return { filecode: code, raw: uploadJson, error: code ? null : 'No filecode in relay response' }
}

// STATUS POLLING + POST-UPLOAD RENAME/MOVE
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const apiId = searchParams.get('apiId')
    const filecode = searchParams.get('filecode')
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

    if (hostType === 'vidara') {
      const statusRes = await fetch(
        `${baseUrl}/video/status?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`,
        { cache: 'no-store' }
      ).then((r) => r.json()).catch(() => null)

      const enc = statusRes?.result?.encodings?.[0]
      const progress = Number(enc?.progress_percentage ?? statusRes?.result?.progress ?? 0)
      const statusText = enc?.status || statusRes?.result?.status || 'processing'
      const ready =
        progress >= 100 ||
        String(statusText).toLowerCase() === 'completed' ||
        String(statusText).toLowerCase() === 'ready' ||
        statusRes?.result?.encodings === null

      let renamed = false
      if (needsRename && title && title !== 'Remote Video') {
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

      return NextResponse.json({ success: true, progress: ready ? 100 : progress, status: statusText, ready, renamed })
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

      const fileExists = Boolean(infoItem && (infoItem.file_code || infoItem.filecode || infoItem.file_title))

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
        progress >= 100 ||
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
          // Fallback to /file/rename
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

      return NextResponse.json({
        success: true,
        progress: ready ? 100 : progress,
        status: statusText,
        ready,
        renamed,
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

    return NextResponse.json({ success: true, progress: ready ? 100 : progress, status: statusText, ready, renamed: false })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

// INJECT / REMOTE UPLOAD ENDPOINT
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
    let relayDebug = null

    if (hostType === 'vidara') {
      // 1. Server Relay Upload
      try {
        const relayResult = await uploadToVidaraViaRelay(baseUrl, key, targetMediaUrl, finalTitle, fldId)
        relayDebug = relayResult
        if (relayResult?.filecode) {
          filecode = relayResult.filecode
          uploadRes = relayResult.raw
        }
      } catch (e) {
        relayDebug = { exception: e.message }
      }

      // 2. Fallback to official /upload/url (only api_key & url, no fld_id!)
      if (!filecode) {
        const endpoint = `${baseUrl}/upload/url?api_key=${encodeURIComponent(key)}&url=${encodeURIComponent(targetMediaUrl)}`
        uploadRes = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
        filecode = extractReturnedFilecode(uploadRes)
      }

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
      // Clean /remote/add (matching Test 1 that worked!)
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
          debug: { relayDebug, urlUploadRes: uploadRes },
        },
        { status: 400 }
      )
    }

    return NextResponse.json({
      success: true,
      hostType,
      hostLabel: apiRow.label,
      filecode,
      embedUrl: `${embedDomain}/e/${filecode}`,
      title: finalTitle,
      thumbnail: resolved.thumbnail,
      sourceType: resolved.sourceType,
      resolvedUrl: targetMediaUrl,
    })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}