import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const videoId = searchParams.get('id')
    
    if (videoId) {
      const { data, error } = await supabase
        .from('videos')
        .select('*')
        .eq('id', videoId)
        .single()
      
      if (error) throw error
      return NextResponse.json(data)
    }
    
    const { data, error } = await supabase
      .from('videos')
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
    const items = Array.isArray(body) ? body : [body]
    
    const cleaned = items.map((v) => ({
      title: (v.title || 'Untitled Video').trim(),
      description: v.description || '',
      video_url: (v.video_url || '').trim(),
      thumbnail_url: (v.thumbnail_url || '').trim(),
      duration: v.duration || 'HD',
      model: (v.model || '').trim(),
      tags: (v.tags || '').trim(),
      section: v.section || 'gay',
      views: Number(v.views) || 0,
    }))
    
    const { data, error } = await supabase
      .from('videos')
      .insert(cleaned)
      .select()
    
    if (error) throw error
    return NextResponse.json({ success: true, data })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function PATCH(request) {
  try {
    const body = await request.json()
    
    // BULK ACTION MODE
    if (Array.isArray(body.ids) && body.ids.length > 0) {
      const { ids, action, model, tags } = body
      
      if (action === 'set_model') {
        const cleanModel = (model || '').trim()
        const { error } = await supabase
          .from('videos')
          .update({ model: cleanModel })
          .in('id', ids)
        
        if (error) throw error
        
        // Ensure model also exists in models table if non-empty
        if (cleanModel) {
          const { data: existingModel } = await supabase
            .from('models')
            .select('id')
            .ilike('name', cleanModel)
            .maybeSingle()
          
          if (!existingModel) {
            await supabase.from('models').insert({ name: cleanModel })
          }
        }
        
        return NextResponse.json({ success: true, updated: ids.length })
      }
      
      if (action === 'add_tags') {
        const incomingTags = (tags || '')
          .split(',')
          .map((t) => t.trim())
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
          const existingList = row.tags ?
            row.tags.split(',').map((t) => t.trim()).filter(Boolean) :
            []
          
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
    
    // SINGLE VIDEO EDIT MODE
    if (body.id) {
      const updates = {}
      if (body.title !== undefined) updates.title = body.title
      if (body.description !== undefined) updates.description = body.description
      if (body.video_url !== undefined) updates.video_url = body.video_url
      if (body.thumbnail_url !== undefined) updates.thumbnail_url = body.thumbnail_url
      if (body.duration !== undefined) updates.duration = body.duration
      if (body.model !== undefined) updates.model = body.model
      if (body.tags !== undefined) updates.tags = body.tags
      if (body.section !== undefined) updates.section = body.section
      if (body.is_bookmarked !== undefined) updates.is_bookmarked = body.is_bookmarked
      
      const { data, error } = await supabase
        .from('videos')
        .update(updates)
        .eq('id', body.id)
        .select()
        .single()
      
      if (error) throw error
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