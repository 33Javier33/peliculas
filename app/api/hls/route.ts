import { NextRequest } from 'next/server'
import { proxiedUrl, verify } from '@/lib/hls-sign-edge'

export const dynamic = 'force-dynamic'
// Edge: arranca al instante (sin "arranque en frío") y corre cerca del usuario
export const runtime = 'edge'

// Intermediario de video en vivo (HLS): permite ver canales que emiten por http (el
// navegador los bloquea en una página https), que no permiten reproducirse desde otra
// web (CORS) o que exigen un Referer / User-Agent. Las listas .m3u8 se reescriben para
// que cada segmento también pase por aquí, siempre con su firma.

const CORS = { 'Access-Control-Allow-Origin': '*' }
// Los segmentos no cambian: quedan en la red de Vercel para el resto de quienes miran
const SEGMENT_CACHE = 'public, max-age=60, s-maxage=120'

// Segmentos de video/audio: se reenvían sin esperar a que terminen de bajar
const isSegment = (url: string) => /\.(ts|aac|m4s|mp4|m4a|m4v|mp3|vtt|webvtt|key|flac|ogg|oga|opus|wav|weba|webm|aiff?)(\?|$)/i.test(url)
// Audios (p. ej. de archive.org) que a veces llegan como "octet-stream": también se reenvían tal cual
const isAudioFile = (url: string, contentType: string) => /^audio\//i.test(contentType) || /\/(download|serve)\//.test(url)

// Tipos que el navegador nunca muestra como página: audio, video, listas y binario. Lo demás
// (páginas, imágenes, documentos) no sale tal cual desde el dominio de la app: si no, se podía
// usar para mostrar cualquier página bajo peliculas-neon.vercel.app
const isMediaType = (ct: string) =>
  !ct || /^(audio|video)\//i.test(ct) || /mpegurl|octet-stream|application\/(ogg|mp4|vnd\.apple)|dash\+xml|^text\/vtt/i.test(ct)

function isPlaylist(url: string, contentType: string, head: string) {
  return /mpegurl/i.test(contentType) || /\.m3u8?(\?|$)/i.test(url) || head.startsWith('#EXTM3U')
}

function parseHttpUrl(raw: string): URL | null {
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null
  } catch {
    return null
  }
}

// Defensa en Edge (sin DNS): evita que una redirección 302 salte a IPs locales o metadatos internos
function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true
  if (h === '::1' || h === '::' || /^(fc|fd|fe80:)/i.test(h)) return true
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return true
  }
  return false
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams
  const url = p.get('u') || ''
  const headers = { referrer: p.get('r') || undefined, userAgent: p.get('a') || undefined, mediaOnly: p.get('k') === 'm' || undefined }
  const signed = /^https?:\/\//i.test(url) ? await verify(url, headers, p.get('s') || '') : null
  if (!signed) return new Response('Firma no válida', { status: 403, headers: CORS })
  let refOrigin: string | undefined
  if (headers.referrer) {
    const refUrl = parseHttpUrl(headers.referrer)
    if (!refUrl) return new Response('Referer no válido', { status: 400, headers: CORS })
    refOrigin = refUrl.origin
  }
  // Enlace de un usuario (o firmado con la clave antigua): solo audio y video, y lo que salga
  // de sus listas queda igual de limitado
  const mediaOnly = !!headers.mediaOnly || signed === 'legacy'
  const subHeaders = { referrer: headers.referrer, userAgent: headers.userAgent, mediaOnly: mediaOnly || undefined }

  let upstream: Response
  let currentUrl = url
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), isSegment(url) ? 20000 : 10000)
  try {
    // El tiempo límite es para que responda; después se deja pasar todo el contenido
    // (un archivo de audio largo puede tardar minutos en llegar completo)
    const range = req.headers.get('range')
    const reqHeaders: Record<string, string> = {
      'User-Agent': headers.userAgent || 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
      ...(headers.referrer && refOrigin ? { Referer: headers.referrer, Origin: refOrigin } : {}),
      ...(range ? { Range: range } : {}),
    }
    let resp: Response | null = null
    for (let hops = 0; hops <= 5; hops++) {
      const parsed = parseHttpUrl(currentUrl)
      if (!parsed || (hops > 0 && isPrivateHost(parsed.hostname))) {
        return new Response('Destino no permitido', { status: 403, headers: CORS })
      }
      resp = await fetch(currentUrl, {
        headers: reqHeaders,
        redirect: 'manual',
        cache: 'no-store',
        signal: ctrl.signal,
      })
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location')
        resp.body?.cancel().catch(() => {})
        if (!loc || hops === 5) return new Response('Canal no disponible', { status: 502, headers: CORS })
        currentUrl = new URL(loc, currentUrl).toString()
        continue
      }
      break
    }
    if (!resp) return new Response('Canal no disponible', { status: 502, headers: CORS })
    upstream = resp
  } catch {
    return new Response('Canal no disponible', { status: 502, headers: CORS })
  } finally {
    clearTimeout(timer)
  }
  if (!upstream.ok) return new Response('Canal no disponible', { status: upstream.status, headers: CORS })

  const contentType = upstream.headers.get('content-type') || ''
  const finalUrl = upstream.url || currentUrl
  // (Un canal de TV que manda sus segmentos con otro tipo sigue sirviendo: se entregan como binario)
  const safeType = (ct: string) => (isMediaType(ct) ? ct || 'video/mp2t' : 'application/octet-stream')
  const looksText = /mpegurl|text|octet-stream/i.test(contentType)
  if (mediaOnly && !isMediaType(contentType) && !(looksText && /^text\/plain/i.test(contentType))) {
    upstream.body?.cancel().catch(() => {})
    return new Response('Solo audio o video', { status: 415, headers: CORS })
  }

  // ¿Lista de reproducción? Se reescribe; si no, se reenvía el segmento tal cual
  if (!isSegment(finalUrl) && !isAudioFile(finalUrl, contentType) && (/mpegurl|text|octet-stream/i.test(contentType) || /\.m3u8?(\?|$)/i.test(finalUrl))) {
    const buffer = await upstream.arrayBuffer()
    const head = new TextDecoder().decode(buffer.slice(0, 16))
    if (isPlaylist(finalUrl, contentType, head)) {
      const text = new TextDecoder().decode(buffer)
      const abs = (u: string) => new URL(u, finalUrl).toString()
      // d=1: solo las listas pasan por aquí; los segmentos de video van directo desde la CDN del canal
      // (mucho menos tráfico por el servidor y más rápido; p. ej. Pluto TV)
      const direct = p.get('d') === '1'
      const isList = (u: string) => /\.m3u8?(\?|$)/i.test(u)
      const via = async (u: string) => (direct ? `${await proxiedUrl(u, subHeaders)}&d=1` : proxiedUrl(u, subHeaders))
      const lines = await Promise.all(
        text.split(/\r?\n/).map(async (line) => {
          const t = line.trim()
          if (!t) return line
          if (t.startsWith('#')) {
            // URI="…" dentro de etiquetas (claves de cifrado, audios, subtítulos, mapas)
            const uris = Array.from(line.matchAll(/URI="([^"]+)"/g), (m) => m[1])
            let out = line
            for (const u of uris) out = out.replace(`URI="${u}"`, `URI="${await via(abs(u))}"`)
            return out
          }
          return direct && !isList(t) ? abs(t) : via(abs(t))
        })
      )
      // La lista cambia cada pocos segundos: se comparte un instante entre quienes miran el mismo canal
      return new Response(lines.join('\n'), {
        headers: { ...CORS, 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'public, max-age=1, s-maxage=2' },
      })
    }
    // (texto que no es una lista: con un enlace de usuario no se entrega)
    if (mediaOnly && !isMediaType(contentType)) return new Response('Solo audio o video', { status: 415, headers: CORS })
    return new Response(buffer, { headers: { ...CORS, 'Content-Type': safeType(contentType), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': SEGMENT_CACHE } })
  }

  // Archivos (segmentos, audio): se reenvían con su rango para poder adelantar
  const out: Record<string, string> = { ...CORS, 'Content-Type': safeType(contentType), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': SEGMENT_CACHE }
  for (const h of ['content-length', 'content-range', 'accept-ranges']) {
    const v = upstream.headers.get(h)
    if (v) out[h] = v
  }
  return new Response(upstream.body, { status: upstream.status, headers: out })
}
