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

function formatDuration(raw, isVidara = false) {
  if (!raw) return 'HD'
  if (typeof raw === 'string' && raw.includes(':')) return raw.trim()
  let num = Number(raw)
  if (!num || isNaN(num) || num <= 0) return 'HD'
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

function extractFileCodeCandidates(input) {
  if (!input) return []
  const clean = String(input).trim().split('?')[0]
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

async function getActiveDomain(hostType, baseUrl = '') {
  const { data } = await supabase
    .from('host_domains')
    .select('domain')
    .eq('host_type', hostType)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle()

  return (data?.domain || deriveFallbackDomain(hostType, baseUrl)).replace(/\/+$/, '')
}

function buildFullEmbedUrl(
  embedDomain,
  hostType,
  code,
  infoObj = null,
  originalInputUrl = '',
  baseUrl = ''
) {
  const cleanDomain = (embedDomain || deriveFallbackDomain(hostType, baseUrl)).replace(/\/+$/, '')

  if (infoObj && typeof infoObj === 'object') {
    const iframeSrcMatch =
      typeof infoObj.embed_code === 'string'
        ? infoObj.embed_code.match(/src=["']([^"']+)["']/i)?.[1]
        : ''

    const urlCandidates = [
      infoObj.protected_embed,
      infoObj.embed_url,
      infoObj.file_embed_url,
      infoObj.player_url,
      infoObj.embed,
      iframeSrcMatch,
      infoObj.file_link,
      infoObj.link,
      infoObj.url,
    ].filter((u) => typeof u === 'string' && u.trim())

    for (const rawUrl of urlCandidates) {
      try {
        const parsed = rawUrl.startsWith('http')
          ? new URL(rawUrl.trim())
          : new URL(rawUrl.trim(), cleanDomain)
        const pathname = parsed.pathname.replace(/^\/(?:d|v|f)\//i, '/e/')
        if (pathname && pathname !== '/' && !pathname.includes('http')) {
          return `${cleanDomain}${pathname}`
        }
      } catch {
        // ignore
      }
    }

    const slug = String(infoObj.slug || infoObj.file_slug || '').trim()
    if (slug && code) {
      return `${cleanDomain}/e/${code}/${slug}`
    }
  }

  if (originalInputUrl && originalInputUrl.includes('http')) {
    try {
      const parsed = new URL(originalInputUrl.trim())
      const pathname = parsed.pathname.replace(/^\/(?:d|v|f)\//i, '/e/')
      if (pathname && pathname !== '/' && !pathname.includes('http')) {
        return `${cleanDomain}${pathname}`
      }
    } catch {
      // ignore
    }
  }

  return code ? `${cleanDomain}/e/${code}` : ''
}

function normalizeFile(f, hostType, embedDomain, originalInputUrl = '', baseUrl = '') {
  const isVidara = hostType === 'vidara'
  const code = f.final_file_code || f.filecode || f.file_code || f.code || ''
  const title = f.video_title || f.title || f.file_title || f.name || 'Untitled'
  const thumb =
    f.player_img ||
    f.thumbnail ||
    f.splash_img ||
    f.single_img ||
    f.file_splash_image ||
    f.file_single_img ||
    ''
  const rawLen = f.video_length || f.length || f.duration || f.file_length || 0
  const views = Number(f.video_views || f.views || f.file_views || 0)
  const created = f.video_created || f.uploaded || f.created || f.file_created || ''

  return {
    filecode: code,
    title,
    thumbnail: thumb,
    duration: formatDuration(rawLen, isVidara),
    views,
    embed_url: buildFullEmbedUrl(embedDomain, hostType, code, f, originalInputUrl, baseUrl),
    created,
    fld_id: String(f.fld_id || f.folder_id || '0'),
  }
}

function parseFoldersArray(res, defaultParentId = '0') {
  const raw =
    res?.result?.folders ||
    res?.data?.folders ||
    res?.folders ||
    (Array.isArray(res?.result) ? res.result : []) ||
    (Array.isArray(res?.data) ? res.data : []) ||
    []

  return raw
    .map((fl) => ({
      fld_id: String(fl.fld_id || fl.id || ''),
      name: fl.name || fl.title || 'Folder',
      parent_id:
        fl.parent_id !== undefined && fl.parent_id !== null && String(fl.parent_id) !== ''
          ? String(fl.parent_id)
          : String(defaultParentId),
    }))
    .filter((fl) => Boolean(fl.fld_id))
}

async function callFirstWorkingEndpoint(endpoints) {
  let lastRes = null
  for (const url of endpoints) {
    try {
      const res = await fetch(url, { cache: 'no-store' }).then((r) => r.json())
      lastRes = res
      const status = Number(res?.status || 200)
      if (status < 400 && !res?.error) {
        return { ok: true, res }
      }
    } catch {
      // try next
    }
  }
  return { ok: false, res: lastRes }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const apiId = searchParams.get('apiId')
    const fldId = searchParams.get('fldId') || '0'
    const page = searchParams.get('page') || '1'

    if (!apiId) {
      return NextResponse.json({ error: 'Missing apiId' }, { status: 400 })
    }

    const { data: apiRow, error } = await supabase
      .from('host_apis')
      .select('*')
      .eq('id', apiId)
      .single()

    if (error || !apiRow) {
      return NextResponse.json({ error: 'API credential not found' }, { status: 404 })
    }

    const hostType = apiRow.host_type.toLowerCase()
    const baseUrl = apiRow.base_url.replace(/\/+$/, '')
    const key = apiRow.api_key.trim()
    const embedDomain = await getActiveDomain(hostType, baseUrl)

    let rootFoldersUrl = ''
    let foldersUrl = ''
    let filesUrl = ''

    if (hostType === 'vidara') {
      rootFoldersUrl = `${baseUrl}/folder/list?api_key=${encodeURIComponent(key)}`
      foldersUrl = `${baseUrl}/folder/list?api_key=${encodeURIComponent(key)}${
        fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
      filesUrl = `${baseUrl}/video/list?api_key=${encodeURIComponent(key)}&page=${page}&limit=100${
        fldId !== '0'
          ? `&fld_id=${encodeURIComponent(fldId)}&folder_id=${encodeURIComponent(fldId)}`
          : ''
      }`
    } else {
      rootFoldersUrl = `${baseUrl}/folder/list?key=${encodeURIComponent(key)}`
      foldersUrl = `${baseUrl}/folder/list?key=${encodeURIComponent(key)}${
        fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
      filesUrl = `${baseUrl}/file/list?key=${encodeURIComponent(key)}&page=${page}&per_page=100${
        fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
    }

    const [foldersRes, rootFoldersRes, filesRes] = await Promise.all([
      fetch(foldersUrl, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({})),
      fldId !== '0'
        ? fetch(rootFoldersUrl, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}))
        : Promise.resolve(null),
      fetch(filesUrl, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({})),
    ])

    const currentList = parseFoldersArray(foldersRes, fldId)
    const rootList = rootFoldersRes ? parseFoldersArray(rootFoldersRes, '0') : currentList

    const returnedSelfOrRoot =
      fldId !== '0' &&
      (currentList.some((fl) => fl.fld_id === String(fldId)) ||
        currentList.some((fl) => fl.parent_id !== String(fldId) && fl.parent_id === '0'))

    const folders =
      fldId === '0'
        ? currentList.filter((fl) => fl.parent_id === '0')
        : returnedSelfOrRoot
        ? currentList.filter((fl) => fl.parent_id === String(fldId) && fl.fld_id !== String(fldId))
        : currentList.filter((fl) => fl.fld_id !== String(fldId))

    const treeMap = new Map()
    for (const fl of rootList) treeMap.set(fl.fld_id, fl)
    for (const fl of folders) treeMap.set(fl.fld_id, fl)
    const allFolders = Array.from(treeMap.values())

    let rawFiles =
      filesRes?.result?.videos ||
      filesRes?.result?.files ||
      filesRes?.data?.videos ||
      filesRes?.data?.files ||
      (Array.isArray(filesRes?.videos) ? filesRes.videos : null) ||
      (Array.isArray(filesRes?.files) ? filesRes.files : null) ||
      (Array.isArray(filesRes?.result) ? filesRes.result : null) ||
      (Array.isArray(filesRes?.data) ? filesRes.data : null) ||
      []

    if (fldId !== '0' && Array.isArray(rawFiles) && rawFiles.length > 0) {
      const hasFolderMeta = rawFiles.some(
        (f) => f.fld_id !== undefined || f.folder_id !== undefined
      )
      const hasNonZeroFolders = rawFiles.some(
        (f) => String(f.fld_id ?? f.folder_id ?? '0') !== '0'
      )
      if (hasFolderMeta && hasNonZeroFolders) {
        rawFiles = rawFiles.filter(
          (f) => String(f.fld_id ?? f.folder_id ?? '0') === String(fldId)
        )
      }
    }

    const files = rawFiles.map((f) => normalizeFile(f, hostType, embedDomain, '', baseUrl))

    return NextResponse.json({
      success: true,
      hostType,
      embedDomain,
      folders,
      allFolders,
      files,
    })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const body = await request.json()
    const { action } = body

    if (action === 'fetch_info') {
      const { urlOrCode, apiId } = body
      const candidates = extractFileCodeCandidates(urlOrCode)
      if (candidates.length === 0) {
        return NextResponse.json({ error: 'Invalid URL or filecode' }, { status: 400 })
      }

      let apiRow = null
      if (apiId) {
        const { data } = await supabase.from('host_apis').select('*').eq('id', apiId).maybeSingle()
        apiRow = data
      } else {
        const lower = (urlOrCode || '').toLowerCase()
        let guessedHost = 'vidara'
        if (lower.includes('byse')) guessedHost = 'byse'
        else if (lower.includes('lulu')) guessedHost = 'lulu'
        else if (lower.includes('voe')) guessedHost = 'voe'
        else if (
          lower.includes('dood') ||
          lower.includes('ds2play') ||
          lower.includes('d000d') ||
          lower.includes('do7go')
        ) {
          guessedHost = 'dood'
        } else {
          const { data: doms } = await supabase.from('host_domains').select('domain, host_type')
          for (const row of doms || []) {
            try {
              const h = new URL(row.domain).hostname.toLowerCase().replace(/^www\./, '')
              if (lower.includes(h)) {
                guessedHost = row.host_type.toLowerCase()
                break
              }
            } catch {
              // ignore
            }
          }
        }

        const { data } = await supabase
          .from('host_apis')
          .select('*')
          .eq('host_type', guessedHost)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle()

        apiRow = data
      }

      if (!apiRow) {
        return NextResponse.json(
          { error: 'No matching active Host API found. Add one in API Credentials first.' },
          { status: 404 }
        )
      }

      const hostType = apiRow.host_type.toLowerCase()
      const baseUrl = apiRow.base_url.replace(/\/+$/, '')
      const key = apiRow.api_key.trim()
      const embedDomain = await getActiveDomain(hostType, baseUrl)

      let rawItem = null
      let matchedCode = candidates[0]

      for (const candidateCode of candidates) {
        const infoUrl =
          hostType === 'vidara'
            ? `${baseUrl}/video/info?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(candidateCode)}`
            : `${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(candidateCode)}`

        const infoRes = await fetch(infoUrl, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
        const rawRes = infoRes?.result
        const found =
          infoRes?.data ||
          (Array.isArray(rawRes) ? rawRes[0] : rawRes?.[candidateCode] || rawRes)

        if (
          found &&
          Number(infoRes?.status || 200) < 400 &&
          (found.filecode || found.file_code || found.code || found.title || found.file_title || found.video_title)
        ) {
          rawItem = found
          matchedCode = found.file_code || found.filecode || found.code || candidateCode
          break
        }
      }

      if (!rawItem) {
        return NextResponse.json({ error: 'Video not found on host.' }, { status: 404 })
      }

      const normalized = normalizeFile(
        { ...rawItem, filecode: rawItem.filecode || rawItem.file_code || rawItem.code || matchedCode },
        hostType,
        embedDomain,
        urlOrCode,
        baseUrl
      )

      return NextResponse.json({ success: true, data: normalized })
    }

    const { apiId } = body
    if (!apiId) {
      return NextResponse.json({ error: 'Missing apiId' }, { status: 400 })
    }

    const { data: apiRow, error: apiErr } = await supabase
      .from('host_apis')
      .select('*')
      .eq('id', apiId)
      .single()

    if (apiErr || !apiRow) {
      return NextResponse.json({ error: 'API credential not found' }, { status: 404 })
    }

    const hostType = apiRow.host_type.toLowerCase()
    const baseUrl = apiRow.base_url.replace(/\/+$/, '')
    const key = apiRow.api_key.trim()

    if (action === 'create_folder') {
      const name = (body.name || '').trim()
      if (!name) return NextResponse.json({ error: 'Folder name required' }, { status: 400 })
      const parentId = body.parentId && body.parentId !== '0' ? body.parentId : ''

      const endpoint =
        hostType === 'vidara'
          ? `${baseUrl}/folder/create?api_key=${encodeURIComponent(key)}&name=${encodeURIComponent(name)}${
              parentId ? `&parent_id=${encodeURIComponent(parentId)}` : ''
            }`
          : `${baseUrl}/folder/create?key=${encodeURIComponent(key)}&name=${encodeURIComponent(name)}${
              parentId ? `&parent_id=${encodeURIComponent(parentId)}` : ''
            }`

      const res = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      if (res?.status && Number(res.status) >= 400) {
        return NextResponse.json({ error: res.msg || 'Host failed to create folder' }, { status: 400 })
      }

      const createdFldId = String(res?.result?.fld_id || res?.result?.id || '')
      return NextResponse.json({ success: true, fld_id: createdFldId, result: res })
    }

    if (action === 'rename_folder') {
      const fldId = String(body.fldId || '').trim()
      const name = String(body.name || '').trim()
      if (!fldId || fldId === '0' || !name) {
        return NextResponse.json({ error: 'Missing fldId or folder name' }, { status: 400 })
      }

      const endpoints =
        hostType === 'vidara'
          ? [
              `${baseUrl}/folder/rename?api_key=${encodeURIComponent(key)}&fld_id=${encodeURIComponent(fldId)}&name=${encodeURIComponent(name)}`,
              `${baseUrl}/folder/edit?api_key=${encodeURIComponent(key)}&fld_id=${encodeURIComponent(fldId)}&name=${encodeURIComponent(name)}`,
            ]
          : [
              `${baseUrl}/folder/rename?key=${encodeURIComponent(key)}&fld_id=${encodeURIComponent(fldId)}&name=${encodeURIComponent(name)}`,
              `${baseUrl}/folder/edit?key=${encodeURIComponent(key)}&fld_id=${encodeURIComponent(fldId)}&name=${encodeURIComponent(name)}`,
            ]

      const { ok, res } = await callFirstWorkingEndpoint(endpoints)
      if (!ok) {
        return NextResponse.json(
          { error: res?.msg || res?.message || 'Host failed to rename folder' },
          { status: 400 }
        )
      }
      return NextResponse.json({ success: true, result: res })
    }

    if (action === 'delete_folder') {
      const fldId = String(body.fldId || '').trim()
      if (!fldId || fldId === '0') {
        return NextResponse.json({ error: 'Missing fldId' }, { status: 400 })
      }

      const endpoints =
        hostType === 'vidara'
          ? [
              `${baseUrl}/folder/delete?api_key=${encodeURIComponent(key)}&fld_id=${encodeURIComponent(fldId)}`,
              `${baseUrl}/folder/remove?api_key=${encodeURIComponent(key)}&fld_id=${encodeURIComponent(fldId)}`,
            ]
          : [
              `${baseUrl}/folder/delete?key=${encodeURIComponent(key)}&fld_id=${encodeURIComponent(fldId)}`,
              `${baseUrl}/folder/remove?key=${encodeURIComponent(key)}&fld_id=${encodeURIComponent(fldId)}`,
            ]

      const { ok, res } = await callFirstWorkingEndpoint(endpoints)
      if (!ok) {
        return NextResponse.json(
          { error: res?.msg || res?.message || 'Host failed to delete folder' },
          { status: 400 }
        )
      }
      return NextResponse.json({ success: true, result: res })
    }

    if (action === 'rename_file') {
      const { filecode, title } = body
      if (!filecode || !title) {
        return NextResponse.json({ error: 'Missing filecode or title' }, { status: 400 })
      }

      const endpoints =
        hostType === 'vidara'
          ? [
              `${baseUrl}/video/rename?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}&title=${encodeURIComponent(title)}`,
            ]
          : hostType === 'voe' || hostType === 'dood'
          ? [
              `${baseUrl}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&title=${encodeURIComponent(title)}`,
              `${baseUrl}/file/edit?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&title=${encodeURIComponent(title)}`,
            ]
          : [
              `${baseUrl}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&title=${encodeURIComponent(title)}`,
              `${baseUrl}/file/edit?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&file_title=${encodeURIComponent(title)}&title=${encodeURIComponent(title)}`,
            ]

      const { res } = await callFirstWorkingEndpoint(endpoints)
      return NextResponse.json({ success: true, result: res })
    }

    if (action === 'move_file') {
      const { filecode, fldId } = body
      if (!filecode || fldId === undefined) {
        return NextResponse.json({ error: 'Missing filecode or fldId' }, { status: 400 })
      }

      const endpoints =
        hostType === 'vidara'
          ? [
              `${baseUrl}/video/move?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`,
            ]
          : hostType === 'voe'
          ? [
              `${baseUrl}/file/set_folder?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`,
              `${baseUrl}/file/move?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`,
            ]
          : [
              `${baseUrl}/file/move?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`,
              `${baseUrl}/file/set_folder?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`,
            ]

      const { res } = await callFirstWorkingEndpoint(endpoints)
      return NextResponse.json({ success: true, result: res })
    }

    if (action === 'delete_file') {
      const { filecode } = body
      if (!filecode) {
        return NextResponse.json({ error: 'Missing filecode' }, { status: 400 })
      }

      const endpoints =
        hostType === 'vidara'
          ? [
              `${baseUrl}/video/delete?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`,
            ]
          : hostType === 'voe'
          ? [
              `${baseUrl}/file/delete?key=${encodeURIComponent(key)}&del_code=${encodeURIComponent(filecode)}`,
              `${baseUrl}/file/delete?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`,
            ]
          : [
              `${baseUrl}/file/delete?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`,
              `${baseUrl}/file/delete?key=${encodeURIComponent(key)}&del_code=${encodeURIComponent(filecode)}`,
            ]

      const { res } = await callFirstWorkingEndpoint(endpoints)
      return NextResponse.json({ success: true, result: res })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}