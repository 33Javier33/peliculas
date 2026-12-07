import { NextRequest } from 'next/server'
import { resolveOwnAudio } from '@/lib/own-stream'

// /api/stream?id=VIDEO_ID → el audio de la canción, reenviado por el servidor de la app
// (con soporte de Range para adelantar y para continuar si la conexión se corta).
// &dl=1&name=Título → se baja como archivo de audio (.m4a) con ese nombre.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') || ''
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return new Response('id inválido', { status: 400 })

  // De a trozos (2 MB): Safari (iPhone) pide la canción por partes y espera recibir exactamente
  // eso; entregar todo de una vez dejaba la función abierta y, si se cortaba, el iPhone se quedaba
  // con los primeros ~30 s. Pedir el resto lo hace el reproductor solo (Android igual).
  const CHUNK = 2 * 1024 * 1024
  const asked = req.headers.get('range') || 'bytes=0-'
  const rm = /bytes=(\d+)-(\d*)/.exec(asked)
  const from = rm ? Number(rm[1]) : 0
  const to = rm && rm[2] ? Math.min(Number(rm[2]), from + CHUNK - 1) : from + CHUNK - 1
  // Sin Range (descarga o caché de la canción entera) o dl=1: se entrega lo pedido completo
  const range = req.nextUrl.searchParams.get('dl') === '1' || !req.headers.get('range') ? asked : `bytes=${from}-${to}`
  for (let attempt = 0; attempt < 2; attempt++) {
    let audio
    try {
      audio = await resolveOwnAudio(id, attempt > 0)
    } catch (err) {
      return new Response(`Audio no disponible: ${(err as Error).message}`, { status: 502 })
    }
    const upstream = await fetch(audio.url, { headers: { Range: range, 'User-Agent': audio.userAgent }, cache: 'no-store' }).catch(() => null)
    // Dirección vencida o rechazada: se pide una nueva una vez
    if (!upstream || upstream.status === 403 || upstream.status === 410) continue
    if (!upstream.ok && upstream.status !== 206) return new Response('Audio no disponible', { status: upstream.status })

    const headers = new Headers({
      'Content-Type': audio.mimeType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    })
    if (req.nextUrl.searchParams.get('dl') === '1') {
      const ext = audio.mimeType.includes('webm') ? 'webm' : 'm4a'
      const name = (req.nextUrl.searchParams.get('name') || id).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120) || id
      headers.set('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}.${ext}`)
    }
    for (const h of ['content-length', 'content-range']) {
      const v = upstream.headers.get(h)
      if (v) headers.set(h, v)
    }
    return new Response(upstream.body, { status: upstream.status, headers })
  }
  return new Response('Audio no disponible', { status: 502 })
}
