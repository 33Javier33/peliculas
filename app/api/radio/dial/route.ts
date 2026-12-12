import { NextRequest, NextResponse } from 'next/server'
import { playableRadios } from '@/lib/live'
import { getDialStations, parseFreqInput } from '@/lib/radio-dial'
import { getRequestRegion } from '@/lib/region'

// /api/radio/dial?country=CL[&lat=&lon=][&freq=107.9][&http=1] → { stations: [{…, freq}], country, city }
// Dial FM: las emisoras del país con su frecuencia (sacada del nombre), de la más baja a la más alta
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const countryParam = (sp.get('country') || '').toUpperCase()
  const country = /^[A-Z]{2}$/.test(countryParam) ? countryParam : getRequestRegion(request, 'CL')
  const lat = parseFloat(sp.get('lat') || '')
  const lon = parseFloat(sp.get('lon') || '')
  const hasGps = isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
  // Sin GPS: la ciudad aproximada de la conexión (si es del mismo país)
  let ipCity: string | undefined
  try {
    const raw = request.headers.get('x-vercel-ip-city')
    if (raw && (request.headers.get('x-vercel-ip-country') || '').toUpperCase() === country) ipCity = decodeURIComponent(raw)
  } catch {}
  const ipLat = parseFloat(request.headers.get('x-vercel-ip-latitude') || '')
  const ipLon = parseFloat(request.headers.get('x-vercel-ip-longitude') || '')
  const useIp = !hasGps && !!ipCity && isFinite(ipLat) && isFinite(ipLon)
  const freq = parseFreqInput(sp.get('freq') || '')
  try {
    const stations = playableRadios(
      await getDialStations({
        country,
        lat: hasGps ? lat : useIp ? ipLat : undefined,
        lon: hasGps ? lon : useIp ? ipLon : undefined,
        city: hasGps ? undefined : ipCity,
        freq,
      }),
      sp.get('http') === '1'
    )
    return NextResponse.json(
      { stations, country, city: hasGps ? undefined : ipCity, located: hasGps ? 'gps' : useIp ? 'ip' : 'none' },
      // Depende de la ubicación: solo en el teléfono de quien la pidió
      { headers: { 'Cache-Control': 'private, max-age=900' } }
    )
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message, stations: [], country }, { status: 502 })
  }
}
