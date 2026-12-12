import { NextRequest, NextResponse } from 'next/server'
import { getShorts } from '@/lib/shorts'

// /api/shorts?q=tema&next=… → { items: Short[], next }
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 80)
  const next = req.nextUrl.searchParams.get('next') || undefined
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
