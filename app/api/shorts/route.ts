import { NextRequest, NextResponse } from 'next/server'
import { getShorts, getChannelShorts } from '@/lib/shorts'

// /api/shorts?q=tema&next=… → { items: Short[], next }
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 80)
  const next = req.nextUrl.searchParams.get('next') || undefined
  // Los Shorts de un canal (al tocar el @)
  const channel = (req.nextUrl.searchParams.get('channel') || '').trim()
  const name = (req.nextUrl.searchParams.get('name') || '').trim().slice(0, 100)
  if (channel || name) {
    if (channel && !/^UC[A-Za-z0-9_-]{20,24}$/.test(channel)) return NextResponse.json({ items: [] }, { status: 400 })
    try {
      const page = await getChannelShorts(channel, name, next)
      return NextResponse.json(page, { headers: { 'Cache-Control': page.items.length ? 'public, s-maxage=3600, stale-while-revalidate=86400' : 'public, s-maxage=120' } })
    } catch (e) {
      return NextResponse.json({ items: [], error: (e as Error).message }, { status: 502 })
    }
  }
  // País: el que manda la app (idioma del teléfono, p. ej. es-CL) o, si no, el de la conexión
  const asked = (req.nextUrl.searchParams.get('region') || '').toUpperCase()
  const fromIp = (req.headers.get('x-vercel-ip-country') || '').toUpperCase()
  const region = /^[A-Z]{2}$/.test(asked) ? asked : /^[A-Z]{2}$/.test(fromIp) ? fromIp : 'CL'
  // Sin país pedido, la respuesta depende de la conexión: no se guarda en la CDN para todos
  const shared = /^[A-Z]{2}$/.test(asked)
  try {
    const page = await getShorts(q, next, region)
    return NextResponse.json(page, { headers: { 'Cache-Control': !shared ? 'private, max-age=3600' : page.items.length ? 'public, s-maxage=21600, stale-while-revalidate=86400' : 'public, s-maxage=300' } })
  } catch (e) {
    return NextResponse.json({ items: [], error: (e as Error).message }, { status: 502 })
  }
}
