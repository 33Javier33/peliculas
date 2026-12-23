import { NextRequest, NextResponse } from 'next/server'
import { findVideoCandidates, isValidVideoId, type VideoCandidate } from '@/lib/audio-sources'

export const dynamic = 'force-dynamic'

// Fuentes alternativas de un video (cuando YouTube no permite verlo insertado)
const cache = new Map<string, { at: number; candidates: VideoCandidate[] }>()
const TTL_MS = 60 * 60 * 1000
const DEAD_MS = 10 * 60 * 1000
const EMPTY_CACHE = { 'Cache-Control': 'public, s-maxage=600' }
let misses = 0
let missAt = 0

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id')
  if (!isValidVideoId(id)) return NextResponse.json({ error: 'id inválido' }, { status: 400 })

  const hit = cache.get(id)
  if (hit && Date.now() - hit.at < TTL_MS) return NextResponse.json({ candidates: hit.candidates })

  // Los servicios alternativos (Piped/Invidious) llevan tiempo caídos: cada consulta tardaba ~5 s
  // en responder «nada» y el video quedaba cargando ese rato antes de avisar. Tras 3 búsquedas
  // seguidas sin nada, se contesta al instante por 10 min (y luego se vuelve a probar)
  if (misses >= 3) {
    if (Date.now() - missAt < DEAD_MS) return NextResponse.json({ candidates: [] }, { headers: EMPTY_CACHE })
    misses = 0
  }
  const candidates = await findVideoCandidates(id).catch(() => [])
  if (candidates.length > 0) {
    misses = 0
    cache.set(id, { at: Date.now(), candidates })
    if (cache.size > 300) cache.delete(cache.keys().next().value as string)
  } else {
    misses++
    missAt = Date.now()
  }
  // (sin fuente: la caché compartida lo recuerda 10 min para ese video)
  return NextResponse.json({ candidates }, { headers: candidates.length ? {} : EMPTY_CACHE })
}
