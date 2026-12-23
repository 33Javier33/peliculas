// Misma firma que lib/hls-sign.ts, pero con Web Crypto para el intermediario /api/hls,
// que corre en Edge (cerca del usuario: menos demora y los canales con bloqueo por país
// ven una conexión sudamericana en vez de una de Estados Unidos).
import { LEGACY_SECRET, LEGACY_UNTIL, signPayload, type StreamHeaders } from '@/lib/hls-sign-shared'

const enc = new TextEncoder()

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function secret(): Promise<string> {
  if (process.env.HLS_PROXY_SECRET) return process.env.HLS_PROXY_SECRET
  const srk = process.env.SUPABASE_SERVICE_ROLE_KEY
  return srk ? 'k:' + hex(await crypto.subtle.digest('SHA-256', enc.encode('cpn-hls:' + srk))) : LEGACY_SECRET
}

const keys = new Map<string, Promise<CryptoKey>>()
const keyFor = (s: string) => {
  let k = keys.get(s)
  if (!k) {
    k = crypto.subtle.importKey('raw', enc.encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    keys.set(s, k)
  }
  return k
}

function base64url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function sign(url: string, h: StreamHeaders, s?: string): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', await keyFor(s ?? (await secret())), enc.encode(signPayload(url, h)))
  return base64url(new Uint8Array(mac)).slice(0, 32)
}

export async function proxiedUrl(url: string, h: StreamHeaders = {}): Promise<string> {
  const params = new URLSearchParams({ u: url, s: await sign(url, h) })
  if (h.referrer) params.set('r', h.referrer)
  if (h.userAgent) params.set('a', h.userAgent)
  if (h.mediaOnly) params.set('k', 'm')
  return `/api/hls?${params.toString()}`
}

function same(a: string, b: string): boolean {
  if (!b || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** 'ok' (firma actual), 'legacy' (clave antigua, por unos días) o null */
export async function verify(url: string, h: StreamHeaders, signature: string): Promise<'ok' | 'legacy' | null> {
  const s = await secret()
  if (same(await sign(url, h, s), signature)) return 'ok'
  if (s !== LEGACY_SECRET && Date.now() < LEGACY_UNTIL && same(await sign(url, h, LEGACY_SECRET), signature)) return 'legacy'
  return null
}
