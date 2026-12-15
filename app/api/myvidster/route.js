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

    // 1. MANUAL ADD CHANNEL
    if (action === 'add_channel_manual') {
      const { channelId, channelName, userId } = body
      if (!channelId || !channelName) {
        return NextResponse.json({ error: 'Channel ID and Name required' }, { status: 400 })
      }

      const cleanChId = String(channelId).trim()
      const cleanName = String(channelName).trim()

      // Upsert check by channel_id
      const { data: existing } = await supabase
        .from('myvidster_channels')
        .select('id')
        .eq('channel_id', cleanChId)
        .maybeSingle()

      if (existing) {
        const { data, error } = await supabase
          .from('myvidster_channels')
          .update({ name: cleanName, user_id: String(userId || '').trim(), account_id: String(accountId || '') })
          .eq('id', existing.id)
          .select()
          .single()
        if (error) throw error
        return NextResponse.json({ success: true, data })
      }

      const { data, error } = await supabase
        .from('myvidster_channels')
        .insert({
          channel_id: cleanChId,
          name: cleanName,
          user_id: String(userId || '').trim(),
          account_id: String(accountId || ''),
        })
        .select()
        .single()

      if (error) throw error
      return NextResponse.json({ success: true, data })
    }

    // 2. FETCH CREDENTIALS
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

    // 3. SYNC CHANNELS (via action=user + action=user_videos + profile fallback)
    if (action === 'sync_channels') {
      if (!userId) {
        return NextResponse.json({ error: 'Account missing User ID (client_id)' }, { status: 400 })
      }

      const foundMap = new Map()

      // A. Fetch user profile via API to get exact username
      let username = ''
      try {
        const uRes = await fetch(
          `https://www.myvidster.com/api/v1.php?action=user&user_id=${encodeURIComponent(userId)}&token=${encodeURIComponent(token)}`,
          { cache: 'no-store' }
        ).then((r) => r.json())
        username = uRes?.user?.username || ''
      } catch {
        // ignore
      }

      // B. Fetch user_videos via API to discover channel_ids used in existing videos
      try {
        const uvRes = await fetch(
          `https://www.myvidster.com/api/v1.php?action=user_videos&user_id=${encodeURIComponent(userId)}&token=${encodeURIComponent(token)}&limit=100`,
          { cache: 'no-store' }
        ).then((r) => r.json())

        const vids = uvRes?.videos || uvRes?.data || []
        if (Array.isArray(vids)) {
          for (const v of vids) {
            const chId = String(v.channel_id || v.channel?.id || '').trim()
            const chName = String(v.channel_name || v.channel?.name || v.channel?.title || '').trim()
            if (chId && chId !== '0') {
              foundMap.set(chId, chName || `Channel ${chId}`)
            }
          }
        }
      } catch {
        // ignore
      }

      // C. Also try profile HTML scrape with resolved username
      if (username) {
        try {
          const html = await fetch(`https://www.myvidster.com/profile/${encodeURIComponent(username)}`, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
            },
            cache: 'no-store',
          }).then((r) => r.text())

          const regex = /href=["'](?:https?:\/\/[^"']*)?\/channel\/(\d+)[^"']*["'][^>]*>([^<]+)<\/a>/gi
          let match
          while ((match = regex.exec(html)) !== null) {
            const chId = match[1].trim()
            const chName = match[2].trim()
            if (chId && chName && !chName.toLowerCase().includes('create')) {
              foundMap.set(chId, chName)
            }
          }
        } catch {
          // ignore
        }
      }

      if (foundMap.size > 0) {
        const rows = Array.from(foundMap.entries()).map(([channel_id, name]) => ({
          channel_id,
          name,
          user_id: userId,
          account_id: String(account.id),
        }))

        for (const row of rows) {
          const { data: existing } = await supabase
            .from('myvidster_channels')
            .select('id')
            .eq('channel_id', row.channel_id)
            .maybeSingle()

          if (!existing) {
            await supabase.from('myvidster_channels').insert(row)
          }
        }

        const { data: allChannels } = await supabase
          .from('myvidster_channels')
          .select('*')
          .order('name', { ascending: true })

        return NextResponse.json({ success: true, channels: allChannels || rows })
      }

      return NextResponse.json(
        {
          error: `No existing channels found via API for ${username || userId}. Click "+ Manual" to add your Channel ID (e.g. 4932053).`,
        },
        { status: 404 }
      )
    }

    // 4. BOOKMARK VIDEO (Official MyVidster v1 spec!)
    if (action === 'bookmark_video') {
      const { video, channelId, privacy = '2', siteUrl = 'https://gaynly.site' } = body
      if (!video) {
        return NextResponse.json({ error: 'Missing video data' }, { status: 400 })
      }
      if (!channelId) {
        return NextResponse.json(
          { error: 'Channel ID is required by MyVidster. Please select or add a channel first.' },
          { status: 400 }
        )
      }

      const cleanBase = siteUrl.replace(/\/+$/, '')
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