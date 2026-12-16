import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

const thumbCache = globalThis.__adminThumbCache || (globalThis.__adminThumbCache = new Map())
const CACHE_TTL_MS = 10 * 60 * 1000

const DEFAULT_API_BASES = {
  vidara: 'https://api.vidara.so/v1',
  byse: 'https://api.byse.sx',
  lulu: 'https://api.lulustream.com/api',
  voe: 'https://voe.sx/api',
  dood: 'https://doodapi.co/api',
}

function healNestedUrl(rawUrl) {
  const s = (rawUrl || '').trim()
  const lastHttp = s.lastIndexOf('http')
  if (lastHttp > 0) return s.slice(lastHttp)
  return s
}

function extractFileCode(url) {
  if (!url) return ''
  const clean = url.trim().split('?')[0]
  const match = clean.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/)([a-zA-Z0-9_-]+)/i)
  if (match?.[1]) return match[1]
  const parts = clean.split('/').filter(Boolean)
  return parts[parts.length - 1] || ''
}

function formatDuration(raw, isVidara = false) {
  if (!raw) return ''
  if (typeof raw === 'string' && raw.includes(':')) return raw.trim()
  let num = Number(raw)
  if (!num || isNaN(num) || num <= 0) return ''
  if (isVidara && num < 300) num = Math.round(num * 60)
  const hrs = Math.floor(num / 3600)
  const mins = Math.floor((num % 3600) / 60)
  const secs = Math.floor(num % 60)
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function detectHostType(url, knownHostnames) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    if (knownHostnames[host]) return knownHostnames[host]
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
  return ''
}

function normalizeTagsString(raw) {
  const list = String(raw || '')
    .split(',')
    .map((t) => t.trim().replace(/^#/, ''))
    .filter(Boolean)

  const seen = new Set()
  const unique = []
  for (const t of list) {
    const lower = t.toLowerCase()
    if (!seen.has(lower)) {
      seen.add(lower)
      unique.push(t)
    }
  }
  return unique.join(', ')
}

function collectImages(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 3) return []
  const urls = []
  const singleKeys = [
    'player_img',
    'thumbnail',
    'splash_img',
    'splash_image',
    'splash',
    'single_img',
    'thumb_img',
    'thumb',
    'poster',
    'poster_img',
    'preview_img',
    'image',
    'file_splash_image',
    'file_single_img',
    'screen',
  ]
  for (const k of singleKeys) {
    if (typeof obj[k] === 'string' && obj[k].startsWith('http')) {
      urls.push(obj[k].trim())
    }
  }
  for (const val of Object.values(obj)) {
    if (
      typeof val === 'string' &&
      val.startsWith('http') &&
      /\.(jpg|jpeg|png|webp)(\?|$)/i.test(val)
    ) {
      urls.push(val.trim())
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      urls.push(...collectImages(val, depth + 1))
    }
  }
  return Array.from(new Set(urls))
}

function extractImageFromHtml(html) {
  if (!html) return ''
  const patterns = [
    /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["'](https?:\/\/[^"']+)["']/i,
    /<meta[^>]+content=["'](https?:\/\/[^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i,
    /VOEPlayer\.poster\s*=\s*["'](https?:\/\/[^"']+)["']/i,
    /<video[^>]+poster=["'](https?:\/\/[^"']+)["']/i,
    /["'](?:poster|splash|splash_img|splash_image|single_img|thumbnail|image)["']\s*:\s*["'](https?:\\?\/\\?\/[^"']+)["']/i,
    /(https?:\/\/[^\s"'<>\\]+\.(?:jpg|jpeg|webp)(?:\?[^\s"'<>\\]*)?)/i,
  ]
  for (const rx of patterns) {
    const m = html.match(rx)
    if (m?.[1]) {
      const cleaned = m[1].replace(/\\\//g, '/').replace(/&amp;/g, '&').trim()
      if (
        cleaned.startsWith('http') &&
        !cleaned.includes('favicon') &&
        !cleaned.includes('logo')
      ) {
        return cleaned
      }
    }
  }
  return ''
}

async function fetchHtmlFollowingJsRedirect(startUrl) {
  let currentUrl = startUrl
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  }

  for (let hop = 0; hop < 3; hop++) {
    const html = await fetch(currentUrl, {
      headers,
      signal: AbortSignal.timeout(3500),
      cache: 'no-store',
    })
      .then((r) => r.text())
      .catch(() => '')

    if (!html) return ''

    if (extractImageFromHtml(html)) return html

    const jsRedirect =
      html.match(/window\.location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]/i) ||
      html.match(/window\.location\.replace\(\s*['"](https?:\/\/[^'"]+)['"]\s*\)/i) ||
      html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+url=(https?:\/\/[^"'>\s]+)/i)

    if (jsRedirect?.[1] && jsRedirect[1] !== currentUrl) {
      currentUrl = jsRedirect[1]
      continue
    }

    return html
  }
  return ''
}

async function fetchLiveHostMeta(url, hostType, apiRow) {
  const filecode = extractFileCode(url)
  if (!filecode) return null

  const cacheKey = `v5:${hostType}:${filecode}`
  const cached = thumbCache.get(cacheKey)
  if (
    cached &&
    Date.now() - cached.ts < CACHE_TTL_MS &&
    (hostType === 'byse' ? cached.duration : cached.thumbnail && cached.duration)
  ) {
    return cached
  }

  let thumbnail = ''
  let duration = ''

  try {
    if (hostType === 'vidara') {
      if (apiRow?.api_key) {
        const base = (apiRow.base_url || DEFAULT_API_BASES.vidara).replace(/\/+$/, '')
        const res = await fetch(
          `${base}/video/info?api_key=${encodeURIComponent(apiRow.api_key)}&filecode=${encodeURIComponent(filecode)}`,
          { signal: AbortSignal.timeout(4500), cache: 'no-store' }
        ).then((r) => r.json()).catch(() => null)

        const info = res?.data || (Array.isArray(res?.result) ? res.result[0] : res?.result)
        const found = collectImages(info)
        thumbnail =
          info?.player_img ||
          info?.thumbnail ||
          info?.splash_img ||
          info?.single_img ||
          found[0] ||
          ''
        duration = formatDuration(
          info?.video_length || info?.length || info?.duration || info?.file_length,
          true
        )
      }

      if (!thumbnail || !duration) {
        let streamOrigin = 'https://vidara.so'
        try {
          streamOrigin = new URL(url).origin
        } catch {
          // fallback
        }
        const originsToTry =
          streamOrigin !== 'https://vidara.so'
            ? [streamOrigin, 'https://vidara.so']
            : ['https://vidara.so']

        for (const origin of originsToTry) {
          const streamRes = await fetch(`${origin}/api/stream`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'Mozilla/5.0',
              Referer: `${origin}/e/${filecode}`,
            },
            body: JSON.stringify({ filecode, device: 'web', codecs: [] }),
            signal: AbortSignal.timeout(3500),
            cache: 'no-store',
          }).then((r) => r.json()).catch(() => null)

          if (streamRes) {
            if (!thumbnail && streamRes.thumbnail) thumbnail = streamRes.thumbnail
            if (!duration && (streamRes.duration || streamRes.length || streamRes.video_length)) {
              duration = formatDuration(
                streamRes.duration || streamRes.length || streamRes.video_length,
                false
              )
            }
            if (thumbnail && duration) break
          }
        }
      }
    } else {
      if (apiRow?.api_key) {
        const base = (apiRow.base_url || DEFAULT_API_BASES[hostType] || '').replace(/\/+$/, '')
        if (base) {
          const extraParam = hostType === 'voe' ? '&details=1' : ''
          const res = await fetch(
            `${base}/file/info?key=${encodeURIComponent(apiRow.api_key)}&file_code=${encodeURIComponent(filecode)}${extraParam}`,
            { signal: AbortSignal.timeout(4500), cache: 'no-store' }
          ).then((r) => r.json()).catch(() => null)

          const rawRes = res?.result
          const info = Array.isArray(rawRes)
            ? rawRes[0]
            : rawRes?.[filecode] || rawRes

          duration = formatDuration(
            info?.file_length || info?.length || info?.video_length || info?.duration,
            false
          )

          if (hostType !== 'byse') {
            const found = collectImages(info)
            thumbnail =
              info?.file_single_img ||
              info?.file_splash_image ||
              info?.single_img ||
              info?.splash_img ||
              info?.splash_image ||
              info?.player_img ||
              info?.thumbnail ||
              found[0] ||
              ''
          }
        }
      }

      if (!thumbnail && hostType !== 'byse') {
        const pagesToTry = [url]
        if (hostType === 'voe') {
          try {
            const origin = new URL(url).origin
            pagesToTry.push(`${origin}/${filecode}`, `https://voe.sx/${filecode}`)
          } catch {
            pagesToTry.push(`https://voe.sx/${filecode}`)
          }
        }

        for (const pageUrl of Array.from(new Set(pagesToTry))) {
          const html = await fetchHtmlFollowingJsRedirect(pageUrl)
          const img = extractImageFromHtml(html)
          if (img) {
            thumbnail = img
            break
          }
        }
      }
    }
  } catch {
    // ignore timeout
  }

  const finalThumb = hostType === 'byse' ? '' : thumbnail
  if (finalThumb || duration) {
    const entry = { thumbnail: finalThumb, duration, ts: Date.now() }
    if ((hostType === 'byse' && duration) || (finalThumb && duration)) {
      thumbCache.set(cacheKey, entry)
    }
    return entry
  }
  return null
}

function getMetadataPriorityList(urls, knownHostnames) {
  const rank = (type) => {
    if (type === 'vidara') return 0
    if (type && type !== 'byse') return 1
    if (type === 'byse') return 2
    return 3
  }
  return urls
    .map((url) => {
      const type = detectHostType(url, knownHostnames)
      return { url, type, r: rank(type) }
    })
    .filter((item) => Boolean(item.type))
    .sort((a, b) => a.r - b.r)
}

async function enrichVideo(video, domainRows, apiRows) {
  const knownHostnames = {}
  if (Array.isArray(domainRows)) {
    for (const row of domainRows) {
      try {
        const host = new URL((row.domain || '').trim()).hostname.toLowerCase()
        knownHostnames[host] = (row.host_type || '').toLowerCase()
      } catch {
        // ignore
      }
    }
  }

  const apiByType = {}
  if (Array.isArray(apiRows)) {
    for (const api of apiRows) {
      const type = (api.host_type || '').toLowerCase()
      if (api.is_active && !apiByType[type]) apiByType[type] = api
    }
  }

  const urls = (video.video_url || '').split(',').map((u) => healNestedUrl(u)).filter(Boolean)
  let liveThumb = (video.thumbnail_url || '').trim()
  if (liveThumb.includes('unsplash.com')) liveThumb = ''
  let liveDuration = (video.duration || '').trim()

  if (!liveThumb || !liveDuration || liveDuration === 'HD') {
    const prioritized = getMetadataPriorityList(urls, knownHostnames)
    for (const { url, type } of prioritized) {
      if (type === 'byse' && liveDuration && liveDuration !== 'HD') continue

      const meta = await fetchLiveHostMeta(url, type, apiByType[type])
      if (type !== 'byse' && meta?.thumbnail && !liveThumb) {
        liveThumb = meta.thumbnail
      }
      if (meta?.duration && (!liveDuration || liveDuration === 'HD')) {
        liveDuration = meta.duration
      }
      if (liveThumb && liveDuration && liveDuration !== 'HD') break
    }
  }

  return {
    ...video,
    thumbnail_url: liveThumb,
    duration: liveDuration || 'HD',
  }
}

async function ensureModelsExist(names) {
  const uniqueNames = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)))
  for (const name of uniqueNames) {
    const { data: existing } = await supabase
      .from('models')
      .select('id')
      .ilike('name', name)
      .maybeSingle()

    if (!existing) {
      await supabase.from('models').insert({ name })
    }
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const videoId = searchParams.get('id')

    const [domainsRes, apisRes] = await Promise.all([
      supabase.from('host_domains').select('domain, host_type, is_active'),
      supabase.from('host_apis').select('label, host_type, api_key, base_url, is_active'),
    ])
    const domainRows = domainsRes.data || []
    const apiRows = apisRes.data || []

    if (videoId) {
      const { data, error } = await supabase
        .from('videos')
        .select('*')
        .eq('id', videoId)
        .single()

      if (error) throw error
      return NextResponse.json(await enrichVideo(data, domainRows, apiRows))
    }

    const { data, error } = await supabase
      .from('videos')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) throw error
    const enriched = await Promise.all((data || []).map((v) => enrichVideo(v, domainRows, apiRows)))
    return NextResponse.json(enriched)
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const body = await request.json()
    const items = Array.isArray(body) ? body : [body]

    const cleaned = items.map((v) => ({
      title: (v.title || 'Untitled Video').trim(),
      description: v.description || '',
      video_url: (v.video_url || '').trim(),
      thumbnail_url: (v.thumbnail_url || '').trim(),
      duration: v.duration || 'HD',
      model: (v.model || '').trim(),
      tags: normalizeTagsString(v.tags || ''),
      section: v.section || 'gay',
      views: Number(v.views) || 0,
    }))

    const { data, error } = await supabase
      .from('videos')
      .insert(cleaned)
      .select()

    if (error) throw error

    await ensureModelsExist(cleaned.map((c) => c.model))

    return NextResponse.json({ success: true, data })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function PATCH(request) {
  try {
    const body = await request.json()

    if (Array.isArray(body.ids) && body.ids.length > 0) {
      const { ids, action, model, tags } = body

      if (action === 'set_model') {
        const cleanModel = (model || '').trim()
        const { error } = await supabase
          .from('videos')
          .update({ model: cleanModel })
          .in('id', ids)

        if (error) throw error

        if (cleanModel) {
          await ensureModelsExist([cleanModel])
        }

        return NextResponse.json({ success: true, updated: ids.length })
      }

      if (action === 'set_tags') {
        const cleanTags = normalizeTagsString(tags || '')
        const { error } = await supabase
          .from('videos')
          .update({ tags: cleanTags })
          .in('id', ids)

        if (error) throw error
        return NextResponse.json({ success: true, updated: ids.length })
      }

      if (action === 'add_tags') {
        const incomingTags = (tags || '')
          .split(',')
          .map((t) => t.trim().replace(/^#/, ''))
          .filter(Boolean)

        if (incomingTags.length === 0) {
          return NextResponse.json({ error: 'No valid tags provided' }, { status: 400 })
        }

        const { data: currentRows, error: fetchErr } = await supabase
          .from('videos')
          .select('id, tags')
          .in('id', ids)

        if (fetchErr) throw fetchErr

        for (const row of currentRows || []) {
          const existingList = row.tags
            ? row.tags.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean)
            : []

          const lowerSet = new Set(existingList.map((t) => t.toLowerCase()))
          for (const newTag of incomingTags) {
            if (!lowerSet.has(newTag.toLowerCase())) {
              existingList.push(newTag)
              lowerSet.add(newTag.toLowerCase())
            }
          }

          await supabase
            .from('videos')
            .update({ tags: existingList.join(', ') })
            .eq('id', row.id)
        }

        return NextResponse.json({ success: true, updated: ids.length })
      }

      if (action === 'mark_bookmarked') {
        const { error } = await supabase
          .from('videos')
          .update({ is_bookmarked: true })
          .in('id', ids)

        if (error) throw error
        return NextResponse.json({ success: true, updated: ids.length })
      }
    }

    if (body.id) {
      const updates = {}
      if (body.title !== undefined) updates.title = body.title
      if (body.description !== undefined) updates.description = body.description
      if (body.video_url !== undefined) updates.video_url = body.video_url
      if (body.thumbnail_url !== undefined) updates.thumbnail_url = body.thumbnail_url
      if (body.duration !== undefined) updates.duration = body.duration
      if (body.model !== undefined) updates.model = body.model
      if (body.tags !== undefined) updates.tags = normalizeTagsString(body.tags)
      if (body.section !== undefined) updates.section = body.section
      if (body.is_bookmarked !== undefined) updates.is_bookmarked = body.is_bookmarked

      const { data, error } = await supabase
        .from('videos')
        .update(updates)
        .eq('id', body.id)
        .select()
        .single()

      if (error) throw error
      if (body.model) await ensureModelsExist([body.model])
      return NextResponse.json({ success: true, data })
    }

    return NextResponse.json({ error: 'Invalid PATCH payload' }, { status: 400 })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url)
    const singleId = searchParams.get('id')

    if (singleId) {
      const { error } = await supabase.from('videos').delete().eq('id', singleId)
      if (error) throw error
      return NextResponse.json({ success: true, deleted: 1 })
    }

    const body = await request.json().catch(() => ({}))
    if (Array.isArray(body.ids) && body.ids.length > 0) {
      const { error } = await supabase.from('videos').delete().in('id', body.ids)
      if (error) throw error
      return NextResponse.json({ success: true, deleted: body.ids.length })
    }

    return NextResponse.json({ error: 'Missing video id(s)' }, { status: 400 })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}