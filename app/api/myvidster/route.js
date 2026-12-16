import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'
import { getClientSiteUrl, normalizeSiteUrl } from '../../../utils/siteConfig'

export const dynamic = 'force-dynamic'

function parseChannelInput(input) {
  if (!input) return null
  const clean = String(input).trim()

  // Case A: Full URL e.g. https://www.myvidster.com/channel/4933155/Str8
  const urlMatch = clean.match(/\/channel\/(\d+)(?:\/([a-zA-Z0-9_\-\s%]+))?/i)
  if (urlMatch) {
    const id = urlMatch[1]
    const rawName = urlMatch[2] ? decodeURIComponent(urlMatch[2]).replace(/_/g, ' ').trim() : ''
    return {
      channelId: id,
      channelName: rawName || `Channel ${id}`,
    }
  }

  // Case B: Pure ID or "ID Name"
  const idMatch = clean.match(/^(\d+)(?:\s+(.+))?$/)
  if (idMatch) {
    return {
      channelId: idMatch[1],
      channelName: (idMatch[2] || `Channel ${idMatch[1]}`).trim(),
    }
  }

  return null
}

export async function GET() {
  try {
    const [accountsRes, channelsRes] = await Promise.all([
      supabase
        .from('host_apis')
        .select('id, label, client_id, api_key, is_active')
        .eq('host_type', 'myvidster')
        .order('created_at', { ascending: false }),
      supabase
        .from('myvidster_channels')
        .select('*')
        .order('name', { ascending: true }),
    ])

    return NextResponse.json({
      accounts: accountsRes.data || [],
      channels: channelsRes.data || [],
    })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const body = await request.json()
    const { action, accountId } = body

    // 1. ADD CHANNEL VIA FULL URL OR ID
    if (action === 'add_channel_url') {
      const { channelInput, userId } = body
      const parsed = parseChannelInput(channelInput)

      if (!parsed || !parsed.channelId) {
        return NextResponse.json(
          { error: 'Invalid channel URL or ID. Please paste a link like: https://www.myvidster.com/channel/4933155/Str8' },
          { status: 400 }
        )
      }

      const { data: existing } = await supabase
        .from('myvidster_channels')
        .select('id')
        .eq('channel_id', parsed.channelId)
        .maybeSingle()

      if (existing) {
        const { data, error } = await supabase
          .from('myvidster_channels')
          .update({
            name: parsed.channelName,
            user_id: String(userId || '').trim(),
            account_id: String(accountId || ''),
          })
          .eq('id', existing.id)
          .select()
          .single()

        if (error) throw error
        return NextResponse.json({ success: true, data })
      }

      const { data, error } = await supabase
        .from('myvidster_channels')
        .insert({
          channel_id: parsed.channelId,
          name: parsed.channelName,
          user_id: String(userId || '').trim(),
          account_id: String(accountId || ''),
        })
        .select()
        .single()

      if (error) throw error
      return NextResponse.json({ success: true, data })
    }

    // 2. FETCH CREDENTIALS FOR BOOKMARK
    const { data: account, error: accErr } = await supabase
      .from('host_apis')
      .select('*')
      .eq('id', accountId)
      .eq('host_type', 'myvidster')
      .single()

    if (accErr || !account) {
      return NextResponse.json(
        { error: 'MyVidster account not found. Add it in API Credentials first.' },
        { status: 404 }
      )
    }

    const userId = (account.client_id || '').trim()
    const token = (account.api_key || '').trim()

    // 3. BOOKMARK VIDEO (Official MyVidster v1 API)
    if (action === 'bookmark_video') {
      const { video, channelId, privacy = '2', siteUrl } = body
      if (!video) {
        return NextResponse.json({ error: 'Missing video data' }, { status: 400 })
      }
      if (!channelId) {
        return NextResponse.json(
          { error: 'Please select a channel first.' },
          { status: 400 }
        )
      }

      const cleanBase = normalizeSiteUrl(siteUrl) || (await getClientSiteUrl())
      if (!cleanBase) {
        return NextResponse.json(
          { error: 'Client Site Domain is not set. Enter and save your Client Site Domain first.' },
          { status: 400 }
        )
      }

      const targetUrl = `${cleanBase}/player/${video.id}`
      const firstEmbed = (video.video_url || '').split(',')[0].trim()
      const embedHtml = firstEmbed
        ? `<iframe src="${firstEmbed}" width="100%" height="100%" frameborder="0" allowfullscreen></iframe>`
        : ''

      const formData = new URLSearchParams()
      formData.append('action', 'bookmark_video')
      formData.append('user_id', userId)
      formData.append('token', token)
      formData.append('channel_id', String(channelId).trim())
      formData.append('url', targetUrl)
      if (embedHtml) formData.append('embed', embedHtml)
      formData.append('title', video.title || 'Untitled Video')
      formData.append('description', video.description || video.title || '')
      formData.append('tags', (video.tags || 'gaynly').replace(/#/g, ''))
      if (video.thumbnail_url) formData.append('thumbnail', video.thumbnail_url)
      formData.append('private', String(privacy))

      const mvRes = await fetch('https://www.myvidster.com/api/v1.php', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'Mozilla/5.0',
        },
        body: formData.toString(),
      })

      const mvText = await mvRes.text()
      let mvJson = null
      try {
        mvJson = JSON.parse(mvText)
      } catch {
        // non-JSON
      }

      const isSuccess =
        mvRes.ok &&
        (mvJson?.ok === true ||
          Boolean(mvJson?.video_id) ||
          mvJson?.status === 'success')

      if (!isSuccess) {
        const errorDetail =
          mvJson?.error?.message ||
          mvJson?.message ||
          mvJson?.error ||
          (mvText.length < 200 ? mvText : `HTTP ${mvRes.status}`)
        return NextResponse.json({ error: errorDetail, raw: mvText.slice(0, 300) }, { status: 400 })
      }

      await supabase
        .from('videos')
        .update({ is_bookmarked: true })
        .eq('id', video.id)

      return NextResponse.json({ success: true, response: mvJson })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url)
    const channelId = searchParams.get('channel_id')
    if (!channelId) {
      return NextResponse.json({ error: 'Missing channel_id' }, { status: 400 })
    }

    const { error } = await supabase
      .from('myvidster_channels')
      .delete()
      .eq('channel_id', channelId)

    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}