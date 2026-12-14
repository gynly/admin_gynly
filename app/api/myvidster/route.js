import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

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

    // Fetch selected MyVidster credentials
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

    if (action === 'sync_channels') {
      if (!userId) {
        return NextResponse.json({ error: 'Account missing User ID (client_id)' }, { status: 400 })
      }

      const profileRes = await fetch(`https://www.myvidster.com/profile/${userId}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
        cache: 'no-store',
      })

      if (!profileRes.ok) {
        return NextResponse.json({ error: `MyVidster profile HTTP ${profileRes.status}` }, { status: 502 })
      }

      const html = await profileRes.text()
      const regex = /href=["'](?:https?:\/\/[^"']*)?\/channel\/(\d+)[^"']*["'][^>]*>([^<]+)<\/a>/gi
      const found = []
      const seen = new Set()
      let match

      while ((match = regex.exec(html)) !== null) {
        const chId = match[1].trim()
        const chName = match[2].trim()
        if (chId && chName && !seen.has(chId) && !chName.toLowerCase().includes('create')) {
          seen.add(chId)
          found.push({
            channel_id: chId,
            name: chName,
            user_id: userId,
            account_id: String(account.id),
          })
        }
      }

      if (found.length > 0) {
        await supabase.from('myvidster_channels').delete().eq('user_id', userId)
        await supabase.from('myvidster_channels').insert(found)
      }

      return NextResponse.json({ success: true, channels: found })
    }

    if (action === 'bookmark_video') {
      const { video, channelId, privacy = '0', contentMeta = '2', siteUrl = 'https://gaynly.vercel.app' } = body
      if (!video) {
        return NextResponse.json({ error: 'Missing video data' }, { status: 400 })
      }

      const cleanBase = siteUrl.replace(/\/+$/, '')
      const targetUrl = `${cleanBase}/player/${video.id}`
      const firstEmbed = (video.video_url || '').split(',')[0].trim()
      const embedCode = firstEmbed
        ? `<iframe src="${firstEmbed}" width="100%" height="100%" frameborder="0" allowfullscreen></iframe>`
        : ''

      const formData = new URLSearchParams()
      formData.append('action', 'bookmark_video')
      formData.append('user_id', userId)
      formData.append('token', token)
      formData.append('url', targetUrl)
      if (embedCode) formData.append('embed_code', embedCode)
      if (channelId) formData.append('channel_id', String(channelId))
      formData.append('title', video.title || 'Untitled Video')
      formData.append('description', video.description || video.title || '')
      formData.append('tags', video.tags || 'gaynly')
      if (video.thumbnail_url) formData.append('thumbnail', video.thumbnail_url)
      formData.append('private', String(privacy))
      formData.append('content_meta', String(contentMeta))

      const mvRes = await fetch('https://www.myvidster.com/api/v1.php?action=bookmark_video', {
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
        // non-JSON fallback
      }

      const isSuccess =
        mvRes.ok &&
        (mvJson?.status === 'success' ||
          mvJson?.result === 'success' ||
          mvJson?.id ||
          mvText.toLowerCase().includes('success'))

      if (!isSuccess) {
        return NextResponse.json(
          { error: mvJson?.message || mvJson?.error || mvText || 'MyVidster rejected request' },
          { status: 400 }
        )
      }

      await supabase
        .from('videos')
        .update({ is_bookmarked: true })
        .eq('id', video.id)

      return NextResponse.json({ success: true, response: mvJson || mvText })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}