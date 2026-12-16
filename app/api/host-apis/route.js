import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

const DEFAULT_BASE_URLS = {
  vidara: 'https://api.vidara.so/v1',
  byse: 'https://api.byse.sx',
  lulu: 'https://api.lulustream.com/api',
  voe: 'https://voe.sx/api',
  dood: 'https://doodapi.co/api',
  myvidster: 'https://www.myvidster.com/api/v1.php',
}

export async function GET() {
  try {
    const { data, error } = await supabase
      .from('host_apis')
      .select('*')
      .order('created_at', { ascending: false })
    
    if (error) throw error
    return NextResponse.json(data || [])
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const body = await request.json()
    const hostType = (body.host_type || 'vidara').toLowerCase().trim()
    const label = (body.label || '').trim()
    const apiKey = (body.api_key || '').trim()
    const baseUrl = (body.base_url || DEFAULT_BASE_URLS[hostType] || '').trim().replace(/\/+$/, '')
    const clientId = (body.client_id || '').trim()
    
    if (!label || !apiKey) {
      return NextResponse.json({ error: 'Label and API Key / Token are required.' }, { status: 400 })
    }
    if (!baseUrl) {
      return NextResponse.json({ error: 'Base API URL is required.' }, { status: 400 })
    }
    
    const { data, error } = await supabase
      .from('host_apis')
      .insert({
        label,
        host_type: hostType,
        api_key: apiKey,
        base_url: baseUrl,
        client_id: clientId,
        is_active: body.is_active !== false,
      })
      .select()
      .single()
    
    if (error) throw error
    return NextResponse.json({ success: true, data })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function PATCH(request) {
  try {
    const body = await request.json()
    if (!body.id) {
      return NextResponse.json({ error: 'Missing API id' }, { status: 400 })
    }
    
    const updates = {}
    if (body.is_active !== undefined) updates.is_active = body.is_active
    if (body.label !== undefined) updates.label = body.label.trim()
    if (body.api_key !== undefined) updates.api_key = body.api_key.trim()
    if (body.base_url !== undefined) updates.base_url = body.base_url.trim().replace(/\/+$/, '')
    if (body.client_id !== undefined) updates.client_id = body.client_id.trim()
    
    const { data, error } = await supabase
      .from('host_apis')
      .update(updates)
      .eq('id', body.id)
      .select()
      .single()
    
    if (error) throw error
    return NextResponse.json({ success: true, data })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    if (!id) {
      return NextResponse.json({ error: 'Missing id' }, { status: 400 })
    }
    
    const { error } = await supabase.from('host_apis').delete().eq('id', id)
    if (error) throw error
    
    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}