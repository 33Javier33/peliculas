// Firma de las direcciones que pasan por el intermediario de video (/api/hls).
// Solo el servidor de la app puede firmar, así el intermediario no lo puede usar nadie
// para otra cosa. La clave sale de HLS_PROXY_SECRET o, si no está, de la clave secreta de
// Supabase que ya tiene Vercel (pasada por un hash: no se puede recuperar). Antes, sin
// HLS_PROXY_SECRET se usaba una clave escrita en el código (público en GitHub): cualquiera
// podía firmar y usar el intermediario para traer cualquier página o archivo.
import { createHash, createHmac, timingSafeEqual } from 'crypto'

import { LEGACY_SECRET, LEGACY_UNTIL, signPayload, type StreamHeaders } from '@/lib/hls-sign-shared'
export type { StreamHeaders }

function secret(): string {
  if (process.env.HLS_PROXY_SECRET) return process.env.HLS_PROXY_SECRET
  const srk = process.env.SUPABASE_SERVICE_ROLE_KEY
  return srk ? 'k:' + createHash('sha256').update('cpn-hls:' + srk).digest('hex') : LEGACY_SECRET
}

function sign(url: string, h: StreamHeaders, key = secret()): string {
  return createHmac('sha256', key).update(signPayload(url, h)).digest('base64url').slice(0, 32)
}

/** Dirección del intermediario para un stream (o un segmento) */
export function proxiedUrl(url: string, h: StreamHeaders = {}): string {
  const params = new URLSearchParams({ u: url, s: sign(url, h) })
  if (h.referrer) params.set('r', h.referrer)
  if (h.userAgent) params.set('a', h.userAgent)
  if (h.mediaOnly) params.set('k', 'm')
  return `/api/hls?${params.toString()}`
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b || '')
  return x.length === y.length && timingSafeEqual(x, y)
}

/** 'ok' (firma actual), 'legacy' (clave antigua, por unos días) o null */
export function verify(url: string, h: StreamHeaders, signature: string): 'ok' | 'legacy' | null {
  const key = secret()
  if (same(sign(url, h, key), signature)) return 'ok'
  if (key !== LEGACY_SECRET && Date.now() < LEGACY_UNTIL && same(sign(url, h, LEGACY_SECRET), signature)) return 'legacy'
  return null
}
