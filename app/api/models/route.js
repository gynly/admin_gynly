import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const { data, error } = await supabase
      .from('models')
      .select('*')
      .order('name', { ascending: true })
    
    if (error) throw error
    return NextResponse.json(data || [])
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const body = await request.json()
    const name = (body.name || '').trim()
    if (!name) {
      return NextResponse.json({ error: 'Model name is required' }, { status: 400 })
    }
    
    const { data, error } = await supabase
      .from('models')
      .insert({
        name,
        image_url: body.image_url || '',
        country: body.country || '',
      })
      .select()
      .single()
    
    if (error) throw error
    return NextResponse.json({ success: true, data })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}