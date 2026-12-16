import { NextResponse } from 'next/server'
import { getClientSiteUrl, saveClientSiteUrl } from '../../../utils/siteConfig'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const siteUrl = await getClientSiteUrl()
    return NextResponse.json({ siteUrl })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const body = await request.json()
    const siteUrl = await saveClientSiteUrl(body.siteUrl)
    return NextResponse.json({ success: true, siteUrl })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 400 })
  }
}