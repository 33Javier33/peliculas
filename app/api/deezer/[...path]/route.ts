import { NextRequest, NextResponse } from 'next/server'

// /api/deezer/… → datos públicos de Deezer para Explorar (listas de éxitos, géneros, lanzamientos,
// playlists editoriales y mixes). Solo estas consultas (lista blanca) y guardadas 6 h en Vercel:
// casi nunca llegan a Deezer y no gastan funciones. Deezer no pide clave para esto.
const DEEZER = process.env.DEEZER_API_BASE || 'https://api.deezer.com'
const ALLOWED = [
  /^chart\/\d+(\/(tracks|albums|artists|playlists))?$/,
  /^genre(\/\d+(\/(artists|radios))?)?$/,
  /^editorial(\/\d+(\/(releases|charts|selection))?)?$/,
  /^playlist\/\d+(\/tracks)?$/,
  /^radio(\/(genres|top|lists))?$/,
  /^radio\/\d+(\/tracks)?$/,
  /^search\/playlist$/,
]

export async function GET(request: NextRequest, { params }: { params: { path: string[] } }) {
  const path = (params.path || []).join('/')
  if (!ALLOWED.some((r) => r.test(path))) return NextResponse.json({ error: 'no permitido' }, { status: 400 })
  const sp = request.nextUrl.searchParams
  const q = new URLSearchParams()
  for (const k of ['limit', 'index', 'q']) {
    const v = sp.get(k)
    if (v) q.set(k, k === 'q' ? v.slice(0, 80) : String(Math.min(Number(v) || 0, 400)))
  }
  const r = await fetch(`${DEEZER}/${path}${q.toString() ? `?${q}` : ''}`, { signal: AbortSignal.timeout(9000), next: { revalidate: 21600 } }).catch(() => null)
  const data = r ? await r.json().catch(() => null) : null
  if (!data || (typeof data === 'object' && 'error' in data)) return NextResponse.json({ error: 'Deezer no respondió' }, { status: 502 })
  return NextResponse.json(data, { headers: { 'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=86400' } })
}
