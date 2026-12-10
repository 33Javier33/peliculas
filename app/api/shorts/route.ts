import { NextRequest, NextResponse } from 'next/server'
import { getShorts } from '@/lib/shorts'

// /api/shorts?q=tema&next=… → { items: Short[], next }
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 80)
  const next = req.nextUrl.searchParams.get('next') || undefined
  const region = /^[A-Z]{2}$/.test(req.nextUrl.searchParams.get('region') || '') ? req.nextUrl.searchParams.get('region')! : 'CL'
  try {
    const page = await getShorts(q, next, region)
    return NextResponse.json(page, { headers: { 'Cache-Control': page.items.length ? 'public, s-maxage=21600, stale-while-revalidate=86400' : 'public, s-maxage=300' } })
  } catch (e) {
    return NextResponse.json({ items: [], error: (e as Error).message }, { status: 502 })
  }
}
