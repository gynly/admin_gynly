import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

const DEFAULT_DOMAINS = {
  vidara: 'https://vidara.so',
  byse: 'https://byse.sx',
  lulu: 'https://lulustream.com',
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

function extractFileCode(input) {
  if (!input) return ''
  const clean = input.trim()
  const match = clean.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/)([a-zA-Z0-9_-]+)/i)
  if (match && match[1]) return match[1]
  const parts = clean.split('?')[0].split('/').filter(Boolean)
  return parts[parts.length - 1] || ''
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

function normalizeFile(f, hostType, embedDomain) {
  const isVidara = hostType === 'vidara'
  const code = f.filecode || f.file_code || f.code || ''
  const title = f.title || f.file_title || f.name || 'Untitled'
  const thumb =
    f.thumbnail ||
    f.splash_img ||
    f.single_img ||
    f.file_splash_image ||
    f.file_single_img ||
    ''
  const rawLen = f.length || f.duration || f.file_length || 0
  const views = Number(f.views || f.file_views || 0)
  const created = f.uploaded || f.created || f.file_created || ''

  return {
    filecode: code,
    title,
    thumbnail: thumb,
    duration: formatDuration(rawLen, isVidara),
    views,
    embed_url: code ? `${embedDomain}/e/${code}` : '',
    created,
    fld_id: String(f.fld_id || f.folder_id || '0'),
  }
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
    const embedDomain = await getActiveDomain(hostType)

    let foldersUrl = ''
    let filesUrl = ''

    if (hostType === 'vidara') {
      foldersUrl = `${baseUrl}/folder/list?api_key=${encodeURIComponent(key)}${
        fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
      filesUrl = `${baseUrl}/video/list?api_key=${encodeURIComponent(key)}&page=${page}&limit=100${
        fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
    } else {
      foldersUrl = `${baseUrl}/folder/list?key=${encodeURIComponent(key)}${
        fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
      filesUrl = `${baseUrl}/file/list?key=${encodeURIComponent(key)}&page=${page}&per_page=100${
        fldId !== '0' ? `&fld_id=${encodeURIComponent(fldId)}` : ''
      }`
    }

    const [foldersRes, filesRes] = await Promise.all([
      fetch(foldersUrl, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({})),
      fetch(filesUrl, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({})),
    ])

    const rawFolders =
      foldersRes?.result?.folders ||
      (Array.isArray(foldersRes?.result) ? foldersRes.result : []) ||
      []

    const rawFiles =
      filesRes?.result?.videos ||
      filesRes?.result?.files ||
      (Array.isArray(filesRes?.result) ? filesRes.result : []) ||
      []

    const folders = rawFolders.map((fl) => ({
      fld_id: String(fl.fld_id || fl.id || ''),
      name: fl.name || fl.title || 'Folder',
      parent_id: String(fl.parent_id || '0'),
    }))

    const files = rawFiles.map((f) => normalizeFile(f, hostType, embedDomain))

    return NextResponse.json({
      success: true,
      hostType,
      embedDomain,
      folders,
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
      const filecode = extractFileCode(urlOrCode)
      if (!filecode) {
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
      const embedDomain = await getActiveDomain(hostType)

      const infoUrl =
        hostType === 'vidara'
          ? `${baseUrl}/video/info?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`
          : `${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`

      const infoRes = await fetch(infoUrl, { cache: 'no-store' }).then((r) => r.json())
      const rawItem = Array.isArray(infoRes?.result) ? infoRes.result[0] : infoRes?.result

      if (!rawItem) {
        return NextResponse.json({ error: 'Video not found on host.' }, { status: 404 })
      }

      const normalized = normalizeFile(
        { ...rawItem, filecode: rawItem.filecode || rawItem.file_code || filecode },
        hostType,
        embedDomain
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

    if (action === 'rename_file') {
      const { filecode, title } = body
      if (!filecode || !title) {
        return NextResponse.json({ error: 'Missing filecode or title' }, { status: 400 })
      }

      const endpoint =
        hostType === 'vidara'
          ? `${baseUrl}/video/rename?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}&title=${encodeURIComponent(title)}`
          : `${baseUrl}/file/edit?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&file_title=${encodeURIComponent(title)}&title=${encodeURIComponent(title)}`

      const res = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      return NextResponse.json({ success: true, result: res })
    }

    if (action === 'move_file') {
      const { filecode, fldId } = body
      if (!filecode || fldId === undefined) {
        return NextResponse.json({ error: 'Missing filecode or fldId' }, { status: 400 })
      }

      const endpoint =
        hostType === 'vidara'
          ? `${baseUrl}/video/move?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`
          : `${baseUrl}/file/move?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}&fld_id=${encodeURIComponent(fldId)}`

      const res = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      return NextResponse.json({ success: true, result: res })
    }

    if (action === 'delete_file') {
      const { filecode } = body
      if (!filecode) {
        return NextResponse.json({ error: 'Missing filecode' }, { status: 400 })
      }

      const endpoint =
        hostType === 'vidara'
          ? `${baseUrl}/video/delete?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(filecode)}`
          : `${baseUrl}/file/delete?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(filecode)}`

      const res = await fetch(endpoint, { cache: 'no-store' }).then((r) => r.json())
      return NextResponse.json({ success: true, result: res })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}