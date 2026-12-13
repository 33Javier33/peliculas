// Puente con la app de Android (APK). Dentro de la app existe window.CPNNative; en el
// navegador no, y todo funciona como siempre.

interface CPNNativeBridge {
  audioBase(): string
  version(): string
  mediaState(json: string): void
  /** APK 1.0.49+: respaldo de la biblioteca en Descargas/PulsoMedia (queda al desinstalar) */
  saveBackup?(json: string): boolean
  /** APK 1.0.51+: la app se abrió con el play del widget */
  takeWidgetPlay?(): boolean
  /** APK 1.0.51+: la app vuelve al fondo */
  toBackground?(): void
  /** El audio de verdad está avanzando (APK con el play nuevo del widget) */
  sounding?(): void
  /** APK 1.0.51+: detener una descarga al teléfono */
  cancelStore?(req: string): void
  /** APK 1.0.21+: menú Compartir de Android */
  share?(text: string): void
}

export function getNative(): CPNNativeBridge | null {
  if (typeof window === 'undefined') return null
  return ((window as unknown as { CPNNative?: CPNNativeBridge }).CPNNative ?? null) || null
}

export const isNativeApp = () => !!getNative()

/** Audio de una canción de YouTube obtenido por el propio teléfono (servidor local de la app) */
export function nativeAudioUrl(videoId: string): string | null {
  const n = getNative()
  if (!n || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null
  try {
    return `${n.audioBase()}/yt/${videoId}`
  } catch {
    return null
  }
}

/** Qué suena (para la notificación y la pantalla bloqueada del teléfono) */
export function reportMediaState(state: {
  title: string
  artist: string
  /** Álbum (radio del auto por Bluetooth). Sin álbum la app pone su nombre */
  album?: string
  artwork?: string
  playing: boolean
  visible: boolean
  /** Segundo en que va y duración (barra de avance de la notificación; APK 1.0.25+) */
  position?: number
  duration?: number
  /** ¿Está en Me gusta? (botón ♥ de la notificación y del widget) */
  liked?: boolean
  /** Id del video (para que otros dispositivos de la cuenta lo puedan poner) */
  id?: string
  /** Lo que viene en la lista: el teléfono sigue con esto si suena por su cuenta (play de la notificación) */
  upcoming?: { id: string; yt?: string; title: string; artist: string; artwork?: string; duration?: number }[]
  /** Su video de YouTube (las de álbumes lo guardan aparte): el teléfono la retoma con la app cerrada */
  yt?: string
}) {
  const n = getNative()
  if (!n) return
  try {
    n.mediaState(JSON.stringify(state))
  } catch {}
}

interface CPNNativePresence {
  presenceAccount?(json: string): void
}

/** Cuenta para que el teléfono avise lo que suena también en segundo plano (token vacío = sin sesión) */
export function reportAccount(json: string) {
  const n = getNative() as (CPNNativeBridge & CPNNativePresence) | null
  try {
    n?.presenceAccount?.(json)
  } catch {}
}

interface CPNNativeVideo {
  videoState?(active: boolean): void
}

/** Hay un video sonando: al salir de la app sigue en una ventana flotante (APKs nuevos) */
export function reportVideoActive(active: boolean) {
  const n = getNative() as (CPNNativeBridge & CPNNativeVideo) | null
  try {
    n?.videoState?.(active)
  } catch {}
}

/** App de Android: dejar lista la siguiente canción (su audio y el comienzo descargado) */
/**
 * ¿La app (PulsoMedia o PulsoMusic) prepara el comienzo de muchas canciones en fila? Las versiones
 * antiguas guardaban solo 3: ahí se preparan solo las 2 próximas. (Se pregunta a la app, no por
 * número de versión: cada app tiene su propia numeración.)
 */
export function nativeListPrefetch(): boolean {
  const n = getNative() as (CPNNativeBridge & { listPrefetch?(): boolean }) | null
  try {
    return !!n?.listPrefetch?.()
  } catch {
    return false
  }
}

/** Preparar una canción más adelante de la lista (en fila, prioridad baja). App nueva; si no, como nativePrefetch */
export function nativePrefetchLater(videoId: string): boolean {
  const n = getNative() as (CPNNativeBridge & { prefetchLater?(id: string): void }) | null
  if (!n?.prefetchLater) return nativePrefetch(videoId)
  try {
    n.prefetchLater(videoId)
    return true
  } catch {
    return false
  }
}

/** Dejar lista la imagen de un video (APK nuevas): aparece al instante al tocar «Video» */
export function nativePrefetchVideo(videoId: string, maxH: number): boolean {
  const n = getNative() as (CPNNativeBridge & { prefetchVideo?(id: string, h: number): void }) | null
  if (!n?.prefetchVideo || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return false
  try {
    n.prefetchVideo(videoId, maxH)
    return true
  } catch {
    return false
  }
}

export function nativePrefetch(videoId: string): boolean {
  const n = getNative() as (CPNNativeBridge & { prefetch?(id: string): void }) | null
  if (!n?.prefetch) return false
  try {
    n.prefetch(videoId)
    return true
  } catch {
    return false
  }
}

const isArchive = (url: string) => {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && (u.hostname === 'archive.org' || u.hostname.endsWith('.archive.org'))
  } catch {
    return false
  }
}

type FileBridge = CPNNativeBridge & { prefetchFile?(url: string): void }

/** App de Android (1.0.14+): audio de archive.org por el teléfono (comienzo listo y ecualizador) */
export function nativeFileUrl(url: string): string | null {
  const n = getNative() as FileBridge | null
  if (!n?.prefetchFile || !isArchive(url)) return null
  try {
    return `${n.audioBase()}/f?u=${encodeURIComponent(url)}`
  } catch {
    return null
  }
}

/** App de Android: dejar lista la siguiente canción de un disco de archive.org */
export function nativePrefetchFile(url: string): boolean {
  const n = getNative() as FileBridge | null
  if (!n?.prefetchFile || !isArchive(url)) return false
  try {
    n.prefetchFile(url)
    return true
  } catch {
    return false
  }
}

/** App de Android 1.0.24+: ecualizador hecho por el teléfono (sin pasar por Web Audio) */
export function hasNativeEq(): boolean {
  return !!(getNative() as (CPNNativeBridge & { eqNative?: unknown }) | null)?.eqNative
}

export type NativeEqStatus = 'ok' | 'busy' | 'unsupported'
export function applyNativeEq(state: { on: boolean; gains: number[]; leveler: boolean; want?: boolean }): NativeEqStatus {
  const n = getNative() as (CPNNativeBridge & { eqNative?: (json: string) => string }) | null
  try {
    const r = n?.eqNative?.(JSON.stringify(state))
    return r === 'ok' || r === 'busy' ? r : 'unsupported'
  } catch {
    return 'unsupported'
  }
}

/** De estas canciones (id de YouTube), las que el teléfono ya tiene listas para sonar al instante */
export function nativeReadyIds(ids: string[]): Set<string> {
  const n = getNative() as (CPNNativeBridge & { readyIds?(json: string): string }) | null
  if (!n?.readyIds || !ids.length) return new Set()
  try {
    const r = JSON.parse(n.readyIds(JSON.stringify(ids)))
    return new Set(Array.isArray(r) ? r.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}
