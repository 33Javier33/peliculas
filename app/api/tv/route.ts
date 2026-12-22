import { NextRequest, NextResponse } from 'next/server'
import { getNationalChannels, getThemedChannels } from '@/lib/tv'
import { getRequestRegion } from '@/lib/region'
import { getPlutoChannels } from '@/lib/pluto'

// /api/tv?list=cl | ?list=cl-rm (región) | ?list=spa (en español, todo el mundo) | ?list=news ; sin list → país del usuario
export const maxDuration = 60

export async function GET(request: NextRequest) {
  const listParam = (request.nextUrl.searchParams.get('list') || '').toLowerCase()

  // Pluto TV: depende de la IP de quien mira, no se guarda en la caché compartida
  if (listParam === 'pluto') {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || request.headers.get('x-real-ip')
    try {
      const channels = await getPlutoChannels(ip || null, getRequestRegion(request))
      return NextResponse.json({ channels, list: 'pluto' }, { headers: { 'Cache-Control': 'private, max-age=300' } })
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message, channels: [], list: 'pluto' }, { status: 502 })
    }
  }
  // Sin lista: se lleva a la del país (esa se guarda 6 h en la caché compartida). Antes la respuesta
  // era privada y cada servidor «frío» armaba la lista de cero: la TV tardaba 12-17 s en cargar
  if (!listParam) {
    const cc = getRequestRegion(request).toLowerCase()
    if (/^[a-z]{2}$/.test(cc))
      return NextResponse.redirect(new URL(`/api/tv?list=${cc}`, request.url), { status: 307, headers: { 'Cache-Control': 'private, max-age=600' } })
  }
  const list = /^[a-z]{2}(-[a-z0-9]{1,3})?$/.test(listParam) || listParam === 'spa' || listParam === 'news'
    ? listParam
    : getRequestRegion(request).toLowerCase()

  try {
    // País: todas las fuentes combinadas (con ciudad); resto: listas temáticas
    const channels = /^[a-z]{2}$/.test(list) ? await getNationalChannels(list) : await getThemedChannels(list)
    return NextResponse.json(
      { channels, list },
      { headers: { 'Cache-Control': listParam ? 'public, s-maxage=21600, stale-while-revalidate=43200' : 'private, max-age=600' } }
    )
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message, channels: [], list }, { status: 502 })
  }
}
