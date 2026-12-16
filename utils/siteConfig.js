import { supabase } from './supabase'

export function normalizeSiteUrl(raw) {
  let clean = String(raw || '').trim().replace(/\/+$/, '')
  if (!clean) return ''
  if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
    clean = `https://${clean}`
  }
  return clean
}

export async function getClientSiteUrl() {
  try {
    const { data } = await supabase
      .from('host_domains')
      .select('domain')
      .eq('host_type', 'client_site')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    
    if (data?.domain) {
      return normalizeSiteUrl(data.domain)
    }
  } catch {
    // fallback to env
  }
  
  return normalizeSiteUrl(
    process.env.CLIENT_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || ''
  )
}

export async function saveClientSiteUrl(rawUrl) {
  const clean = normalizeSiteUrl(rawUrl)
  if (!clean) throw new Error('Client Site Domain is required')
  
  await supabase
    .from('host_domains')
    .update({ is_active: false })
    .eq('host_type', 'client_site')
  
  const { data: existing } = await supabase
    .from('host_domains')
    .select('id')
    .eq('host_type', 'client_site')
    .eq('domain', clean)
    .limit(1)
    .maybeSingle()
  
  if (existing?.id) {
    const { error } = await supabase
      .from('host_domains')
      .update({ is_active: true })
      .eq('id', existing.id)
    if (error) throw error
  } else {
    const { error } = await supabase.from('host_domains').insert({
      domain: clean,
      host_type: 'client_site',
      is_active: true,
    })
    if (error) throw error
  }
  
  return clean
}