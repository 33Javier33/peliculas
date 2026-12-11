import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'crypto'

export const maxDuration = 10

// /api/segments?id=VIDEO → partes sin música de un video musical (intros habladas, escenas,
// finales largos) marcadas por la comunidad de SponsorBlock (categoría «music_offtopic»).
// Se consulta por los primeros 4 caracteres del hash del id: SponsorBlock no sabe qué video es.
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') || ''
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return NextResponse.json({ segments: [] }, { status: 400 })
  const prefix = createHash('sha256').update(id).digest('hex').slice(0, 4)
  const url = `https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${encodeURIComponent('["music_offtopic"]')}&actionTypes=${encodeURIComponent('["skip"]')}`
  const cache = { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800' }
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'PulsoMusic' } })
    // 404: ningún video con ese comienzo de hash tiene partes marcadas
    if (r.status === 404) return NextResponse.json({ segments: [] }, { headers: cache })
    if (!r.ok) return NextResponse.json({ segments: [] }, { status: 502 })
    const all = (await r.json()) as { videoID: string; segments?: { segment: [number, number]; category: string; actionType: string; videoDuration?: number }[] }[]
    const mine = all.find((v) => v.videoID === id)?.segments ?? []
    const segments = mine
      .filter((s) => s.category === 'music_offtopic' && s.actionType === 'skip' && s.segment[1] - s.segment[0] >= 2)
      .map((s) => [Math.round(s.segment[0] * 10) / 10, Math.round(s.segment[1] * 10) / 10, s.videoDuration ? Math.round(s.videoDuration) : 0])
      .sort((a, b) => a[0] - b[0])
    return NextResponse.json({ segments }, { headers: cache })
  } catch {
    return NextResponse.json({ segments: [] }, { status: 502 })
  }
}
