import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const { data, error } = await supabase
      .from('host_domains')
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
    let domain = (body.domain || '').trim().replace(/\/+$/, '')
    const hostType = (body.host_type || 'vidara').toLowerCase().trim()
    const isActive = body.is_active !== false
    
    if (!domain) {
      return NextResponse.json({ error: 'Domain URL is required' }, { status: 400 })
    }
    if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
      domain = `https://${domain}`
    }
    
    if (isActive) {
      await supabase
        .from('host_domains')
        .update({ is_active: false })
        .eq('host_type', hostType)
    }
    
    const { data, error } = await supabase
      .from('host_domains')
      .insert({
        domain,
        host_type: hostType,
        is_active: isActive,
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
    if (!body.id || !body.host_type) {
      return NextResponse.json({ error: 'Missing id or host_type' }, { status: 400 })
    }
    
    await supabase
      .from('host_domains')
      .update({ is_active: false })
      .eq('host_type', body.host_type)
    
    const { data, error } = await supabase
      .from('host_domains')
      .update({ is_active: true })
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
    
    const { error } = await supabase.from('host_domains').delete().eq('id', id)
    if (error) throw error
    
    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}