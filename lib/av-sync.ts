// Sincronía entre la imagen del video y el sonido de la canción.
// El teléfono tarda un poco en hacer sonar el audio (parlante ~0,05-0,1 s; audífonos o parlantes
// Bluetooth 0,15-0,3 s o más): el «segundo» del audio va adelantado a lo que se escucha. La imagen
// se pega a lo que se ESCUCHA: se le descuenta ese retraso (automático) y el ajuste de la persona
// (Configuración → Sincronía de los videos).

const KEY = 'cpn-av-offset'
export const AV_EVENT = 'cpn-av-offset'

let autoLatency: number | null = null

/** Retraso del sonido: el que informa el teléfono (incluye el Bluetooth) o el navegador; si no, 0,1 s */
export function audioLatency(): number {
  // App de Android (1.0.172+): el teléfono lo sabe exacto y cambia al conectar o desconectar audífonos
  try {
    const ms = (window as unknown as { CPNNative?: { audioLatencyMs?: () => number } }).CPNNative?.audioLatencyMs?.()
    if (typeof ms === 'number' && ms > 0 && ms < 2000) return ms / 1000
  } catch {}
  if (autoLatency != null) return autoLatency
  autoLatency = 0.1
  try {
    const Ctx = (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext
    if (Ctx) {
      const ctx = new Ctx({ latencyHint: 'playback' })
      const read = () => {
        const out = (ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0
        const total = out + (ctx.baseLatency ?? 0)
        if (total > 0.01 && total < 1) autoLatency = total
      }
      read()
      // Algunos teléfonos lo informan recién con el sistema de audio andando
      ctx.resume?.().then(() => setTimeout(() => {
        read()
        ctx.close().catch(() => {})
      }, 300)).catch(() => ctx.close().catch(() => {}))
    }
  } catch {}
  return autoLatency
}

// El ajuste a mano era de cuando la app descontaba sola el retraso del audio. Desde que eso se
// quitó, un ajuste guardado de esa época deja la imagen corrida (adelantada si se había ajustado
// para «adelantarla»): se borra una vez y la sincronía vuelve a ser automática
const RESET_KEY = 'cpn-av-offset-reset'
function resetOldOffset() {
  try {
    if (localStorage.getItem(RESET_KEY) === '2') return
    localStorage.removeItem(KEY)
    localStorage.setItem(RESET_KEY, '2')
  } catch {}
}

// ===== Salida de audio: un ajuste para cada una =====
// Los audífonos inalámbricos atrasan el sonido (0,2-0,5 s según el modelo) y el teléfono no siempre
// lo descuenta: la imagen se veía antes. Cada salida (Bluetooth, con cable, parlante) guarda su
// propio ajuste y se usa solo al conectar o desconectar los audífonos.
export type AudioRoute = 'bt' | 'wired' | 'phone'
export const ROUTE_LABEL: Record<AudioRoute, string> = { bt: 'audífonos Bluetooth', wired: 'audífonos con cable', phone: 'parlante del teléfono' }

export function audioRoute(): AudioRoute {
  try {
    const n = (window as unknown as { CPNNative?: { audioOutput?: () => string; audioLatencyMs?: () => number } }).CPNNative
    const r = n?.audioOutput?.()
    if (r === 'bt' || r === 'wired' || r === 'phone') return r
    // Apps sin esa función: el retraso que informa el teléfono delata el Bluetooth (más de 0,12 s)
    const ms = n?.audioLatencyMs?.()
    if (typeof ms === 'number' && ms > 120) return 'bt'
  } catch {}
  return 'phone'
}

const routeKey = (r: AudioRoute) => (r === 'phone' ? KEY : `${KEY}:${r}`)

/** Ajuste inicial con Bluetooth (antes de que la persona lo afine): lo que informa el teléfono, o 0,25 s */
function btDefault(): number {
  try {
    const ms = (window as unknown as { CPNNative?: { audioLatencyMs?: () => number } }).CPNNative?.audioLatencyMs?.()
    if (typeof ms === 'number' && ms > 120 && ms < 800) return Math.round(ms - 60)
  } catch {}
  return 250
}

/** Ajuste de la salida que suena ahora (milisegundos; + = la imagen va más atrasada) */
export function userOffsetMs(): number {
  resetOldOffset()
  const r = audioRoute()
  try {
    const raw = localStorage.getItem(routeKey(r))
    if (raw == null) return r === 'bt' ? btDefault() : 0
    const n = Number(raw)
    return isFinite(n) ? Math.max(-1000, Math.min(1000, n)) : 0
  } catch {
    return 0
  }
}

export function setUserOffsetMs(ms: number) {
  resetOldOffset()
  try {
    localStorage.setItem(routeKey(audioRoute()), String(Math.round(Math.max(-1000, Math.min(1000, ms)))))
  } catch {}
  window.dispatchEvent(new Event(AV_EVENT))
}

// Al conectar o desconectar audífonos (aviso del teléfono): la imagen toma el ajuste de esa salida
if (typeof window !== 'undefined') {
  let last = ''
  const check = () => {
    const r = audioRoute()
    if (r !== last) {
      last = r
      window.dispatchEvent(new Event(AV_EVENT))
    }
  }
  // (el Bluetooth tarda 1-2 s en quedar activo: se revisa varias veces)
  window.addEventListener('cpn-audio-route', () => [800, 2500, 6000].forEach((ms) => setTimeout(check, ms)))
  setInterval(check, 5000)
}

/**
 * Lo que la imagen va detrás del «segundo» del audio (segundos): solo el ajuste de la persona.
 * (El retraso del audio del teléfono ya lo considera Android al informar el segundo de la canción;
 * descontarlo otra vez atrasaba la imagen)
 */
export function videoLag(): number {
  return userOffsetMs() / 1000
}
