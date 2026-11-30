// Uso de las apps y la web, para el panel de administración (/admin): dispositivos activos,
// canciones más escuchadas y errores. Va DIRECTO a Supabase (no pasa por Vercel, no gasta su cuota)
// y sin datos personales: el dispositivo es un número al azar.
import { supabasePublic } from '@/lib/supabase-public'
import { getNative, isNativeApp } from '@/lib/native'
import { isMusicApp } from '@/lib/app-flavor'
import { useAccountStore } from '@/store/accountStore'

/** Correo de la cuenta personal (si hay sesión): el panel muestra a quién le pasa cada cosa */
const email = () => {
  try {
    return useAccountStore.getState().email ?? ''
  } catch {
    return ''
  }
}

const DEVICE_KEY = 'cpn-uso-device'

function device(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = Math.random().toString(36).slice(2) + Date.now().toString(36)
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return ''
  }
}

export const usageApp = () => (isNativeApp() ? (isMusicApp() ? 'music' : 'media') : 'web')

export function usageVersion(): string {
  try {
    if (isNativeApp()) return String(getNative()?.version?.() ?? '')
  } catch {}
  return String(process.env.NEXT_PUBLIC_APP_VERSION ?? '')
}

const rpc = (fn: string, args: Record<string, unknown>) => {
  try {
    void supabasePublic()
      .rpc(fn, args)
      .then(
        () => {},
        () => {}
      )
  } catch {}
}

/** Una vez al día por dispositivo: que se usó hoy (y si tiene cuenta) */
export function pingDaily(hasAccount: boolean) {
  try {
    const day = new Date().toISOString().slice(0, 10) + (hasAccount ? 'c' : '')
    if (localStorage.getItem('cpn-uso-dia') === day) return
    localStorage.setItem('cpn-uso-dia', day)
  } catch {
    return
  }
  rpc('uso_ping', { p_device: device(), p_app: usageApp(), p_version: usageVersion(), p_cuenta: hasAccount, p_email: hasAccount ? email() : '' })
}

let lastPlay = ''
/** Una canción empezó a sonar */
export function reportPlay(t: { id: string; title: string; channelTitle?: string }) {
  if (!t.id || t.id === lastPlay) return
  lastPlay = t.id
  const title = t.title.replace(/^[^-–]+[-–]\s*/, '') || t.title
  const artist = (/ [-–] /.test(t.title) ? t.title.split(/ [-–] /)[0] : '') || t.channelTitle || ''
  rpc('uso_play', { p_track: t.id.replace(/^yta-/, ''), p_titulo: title, p_artista: artist, p_device: device() })
}

// Errores que no dicen nada útil (o que no son de la app)
const NOISE = /ResizeObserver loop|^Script error\.?$|AbortError|The play\(\) request was interrupted|NotAllowedError|cancelled|Load failed$|top\.GLOBALS|chrome-extension:/i

/**
 * El texto del error. Algunos llegan como un «evento» del navegador (salía «[object Event]»): casi
 * siempre es un archivo externo que no se pudo cargar (sin conexión o bloqueado); se dice cuál.
 */
function describe(err: unknown): string {
  if (typeof err === 'string') return err
  if (typeof Event !== 'undefined' && err instanceof Event) {
    const t = err.target as (Element & { src?: string; href?: string; url?: string; currentSrc?: string }) | null
    const tag = t && 'tagName' in t ? t.tagName.toLowerCase() : t && 'url' in t ? 'conexión en vivo' : 'recurso'
    let where = ''
    try {
      const u = new URL(String(t?.currentSrc || t?.src || t?.href || t?.url || ''), location.href)
      where = ` ${u.hostname}${u.pathname.slice(0, 60)}`
    } catch {}
    return `No se pudo cargar un recurso externo (${tag}${where}) · evento «${err.type}»`
  }
  const e = err as { message?: string; name?: string } | null
  return String(e?.message || e?.name || err || '')
}

/** Un error de la app (como mucho una vez cada 6 h el mismo, por dispositivo) */
export function reportError(where: string, err: unknown) {
  try {
    let msg = describe(err)
    msg = msg.trim().slice(0, 500)
    if (!msg || NOISE.test(msg)) return
    // Un archivo externo que no cargó sin internet no es una falla de la app (se reintenta solo)
    if (/^No se pudo cargar un recurso externo/.test(msg) && typeof navigator !== 'undefined' && navigator.onLine === false) return
    const key = 'cpn-uso-err'
    const seen = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, number>
    const sig = `${where}|${msg.slice(0, 120)}`
    const now = Date.now()
    if (seen[sig] && now - seen[sig] < 6 * 3600 * 1000) return
    seen[sig] = now
    // (se guardan solo los últimos 40)
    const keep = Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 40)
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(keep)))
    rpc('uso_error', {
      p_device: device(),
      p_app: usageApp(),
      p_version: usageVersion(),
      p_donde: where.slice(0, 60),
      p_mensaje: msg,
      p_online: typeof navigator === 'undefined' ? true : navigator.onLine,
      p_pagina: typeof location === 'undefined' ? '' : location.pathname.slice(0, 200),
      p_email: email(),
    })
  } catch {}
}

/** Se abrió la app o la web (o se volvió a ella después de 30 min): fecha y hora para el panel */
export function reportConnection() {
  try {
    const last = Number(localStorage.getItem('cpn-uso-conexion')) || 0
    if (Date.now() - last < 30 * 60 * 1000) return
    localStorage.setItem('cpn-uso-conexion', String(Date.now()))
  } catch {
    return
  }
  rpc('uso_conexion', { p_device: device(), p_app: usageApp(), p_version: usageVersion(), p_email: email() })
}

// ===== Perfil del dispositivo (también sin cuenta; sin datos personales) =====
type UAData = { mobile?: boolean; platform?: string; brands?: { brand: string; version: string }[]; getHighEntropyValues?: (h: string[]) => Promise<{ model?: string; platformVersion?: string }> }

function parseUA(ua: string) {
  const android = ua.match(/Android\s([\d.]+)/)
  const ios = ua.match(/(?:iPhone|iPad).*?OS\s([\d_]+)/)
  const sistema = android
    ? `Android ${android[1]}`
    : ios
      ? `iOS ${ios[1].replace(/_/g, '.')}`
      : /Windows NT 10/.test(ua)
        ? 'Windows 10/11'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X/.test(ua)
            ? 'macOS'
            : /CrOS/.test(ua)
              ? 'ChromeOS'
              : /Linux/.test(ua)
                ? 'Linux'
                : ''
  // Modelo en Android: «; SM-A546E Build/…» o «; Pixel 7)»
  const m = ua.match(/Android [\d.]+;\s*(?:[a-z]{2}[-_][A-Za-z]{2};\s*)?([^;)]+?)(?:\sBuild\/|\))/)
  let modelo = m && !/^K$/.test(m[1].trim()) ? m[1].trim() : ''
  if (!modelo && /iPhone/.test(ua)) modelo = 'iPhone'
  if (!modelo && /iPad/.test(ua)) modelo = 'iPad'
  const navegador = /SamsungBrowser/.test(ua)
    ? 'Samsung Internet'
    : /EdgA?\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /; wv\)/.test(ua)
            ? 'WebView'
            : /Chrome\//.test(ua)
              ? 'Chrome'
              : /Safari\//.test(ua)
                ? 'Safari'
                : ''
  return { sistema, modelo, navegador }
}

/** Una vez al día: el equipo (modelo, sistema, pantalla, idioma, país, red…) para el panel */
export async function reportProfile() {
  try {
    const day = new Date().toISOString().slice(0, 10)
    if (localStorage.getItem('cpn-uso-perfil') === day) return
    localStorage.setItem('cpn-uso-perfil', day)
    const ua = navigator.userAgent
    const p = parseUA(ua)
    // Chrome / WebView de Android: el modelo exacto (el texto del navegador a veces lo oculta)
    const uad = (navigator as unknown as { userAgentData?: UAData }).userAgentData
    if (uad?.getHighEntropyValues) {
      const h = await uad.getHighEntropyValues(['model', 'platformVersion']).catch(() => null)
      if (h?.model) p.modelo = h.model
      if (h?.platformVersion && /Android/.test(p.sistema) && !/\d/.test(p.sistema)) p.sistema = `Android ${h.platformVersion}`
    }
    const lang = navigator.language || ''
    const c = (navigator as unknown as { connection?: { type?: string; effectiveType?: string } }).connection
    const native = isNativeApp()
    const info = {
      app: usageApp(),
      modelo: p.modelo,
      sistema: p.sistema,
      navegador: native ? `App ${usageApp() === 'music' ? 'PulsoMusic' : 'PulsoMedia'} ${usageVersion()}`.trim() : p.navegador,
      pantalla: `${screen.width}×${screen.height}${devicePixelRatio > 1 ? ` @${Math.round(devicePixelRatio * 10) / 10}x` : ''}`,
      idioma: lang,
      pais: (lang.split('-')[1] || '').toUpperCase(),
      zona: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      red: c ? [c.type, c.effectiveType].filter(Boolean).join(' · ') : '',
      memoria: (navigator as unknown as { deviceMemory?: number }).deviceMemory ? `${(navigator as unknown as { deviceMemory: number }).deviceMemory} GB` : '',
      tema: localStorage.getItem('cpn-theme') || '',
    }
    rpc('uso_perfil_set', { p_device: device(), p_info: info })
  } catch {}
}

const pageSeen = new Map<string, number>()
/** Página visitada (con su título: la película, el artista o la sección). Una vez cada 10 min la misma */
export function reportPage(path: string, title: string) {
  try {
    if (!path || path.startsWith('/admin')) return
    const now = Date.now()
    if (now - (pageSeen.get(path) ?? 0) < 10 * 60 * 1000) return
    pageSeen.set(path, now)
    const t = title.replace(/\s*[|·–-]\s*(Pulso\s?(Media|Music)|Películas).*$/i, '').trim()
    rpc('uso_pagina', { p_device: device(), p_pagina: path.slice(0, 200), p_titulo: t.slice(0, 160) })
  } catch {}
}
