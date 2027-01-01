'use client'

import { getNative } from '@/lib/native'
import { reportError } from '@/lib/usage'
import { useMusicStore, parseTrackMeta } from '@/store/musicStore'
import { ytIdOf } from '@/lib/pip'
import { castKind } from '@/lib/native-cast'
import type { MusicVideo } from '@/lib/youtube-music'
import { isBlocked } from '@/store/blockStore'

// ===== Reproductor del teléfono para toda la música (APK con NativePlayer) =====
// El <audio> de la página deja de sonar: se convierte en un control remoto del reproductor del
// teléfono (ExoPlayer, como NewPipe). Todo el código del reproductor sigue usando el mismo
// elemento (play, pause, currentTime, eventos…) sin saber que el sonido sale de otro lado.
// Las direcciones que no son del teléfono (radios en vivo, enlaces externos) suenan en la página
// como siempre.

type NP = {
  npAttach(): void
  npDetach(): void
  npSrc(src: string, id: string, meta: string | null): void
  npPlay(): void
  npPause(): void
  npSeek(ms: number): void
  npVolume(v: number): void
  npSpeed(r: number): void
  npUpcoming(json: string): void
  npState(): string
  npRadioPath?(url: string): string
  npRadio?(): string
  npRadioSeek?(back: number): void
  npRadioWarm?(url: string): void
}

type State = {
  src: string
  id: string
  pos: number
  dur: number
  buf: number
  pw: boolean
  playing: boolean
  state: number
  seeking: boolean
  itemGen: number
  itemReason: string
  pauseGen: number
  pauseReason: string
  playGen: number
  errGen: number
  err: string
  endGen: number
}

// (v2: ahora viene encendido para todos; la opción vieja de la beta ya no cuenta)
const KEY = 'cpn-native-player-v2'
const NORM_KEY = 'cpn-normalize'

const np = (): NP | null => {
  const n = getNative() as unknown as Partial<NP> | null
  return n && typeof n.npState === 'function' ? (n as NP) : null
}

/** ¿La APK trae el reproductor del teléfono? */
export const nativePlayerAvailable = () => !!np()

/**
 * Reproductor del teléfono para toda la música: encendido salvo que se apague en Configuración.
 * Con él hay UN solo reproductor (con la app abierta o cerrada): nunca se pasa la canción de la
 * página al teléfono y de vuelta, que era lo que dejaba cortes al entrar o salir de la app
 */
export function getNativePlayerPref(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}
export function setNativePlayerPref(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {}
  if (!on) np()?.npDetach()
}
export const nativePlayerOn = () => nativePlayerAvailable() && getNativePlayerPref()

/** Volumen parejo entre canciones (con el reproductor del teléfono) */
export function getNormalize(): boolean {
  try {
    return localStorage.getItem(NORM_KEY) !== '0'
  } catch {
    return true
  }
}
export function setNormalize(on: boolean) {
  try {
    localStorage.setItem(NORM_KEY, on ? '1' : '0')
  } catch {}
  sendUpcoming()
}

const base = () => {
  try {
    return getNative()?.audioBase() ?? ''
  } catch {
    return ''
  }
}
const isPhoneSrc = (src: string) => {
  const b = base()
  return !!b && !!src && src.startsWith(b)
}
const noQuery = (s: string) => s.replace(/\?.*$/, '')

// ===== Radios en vivo por el teléfono (APK con RadioRelay) =====
// Todas las emisoras suenan en el reproductor del teléfono: arrancan al instante, siguen con la
// pantalla apagada, guardan los últimos minutos (pausar y seguir, retroceder) y se reconectan solas

/** Dirección del teléfono de una emisora (null: suena en la página como antes) */
export function nativeRadioSrc(url: string | undefined): string | null {
  if (!url || !nativePlayerOn()) return null
  try {
    const path = np()?.npRadioPath?.(url)
    if (typeof path !== 'string' || !path.startsWith('/r/')) return null
    const b = base()
    return b ? b + path : null
  } catch {
    return null
  }
}

/** ¿Las radios suenan en el teléfono? (ahí también las que no tienen candado, http://) */
export const nativeRadioOn = () => !!nativeRadioSrc('https://example.com/stream')

export type NativeRadioInfo = { raw: string; artist: string; song: string; art: string; behind: number; maxBack: number }

/** Lo que suena en la emisora según el teléfono (título que manda la emisora y cuánto va atrás del vivo) */
export function nativeRadioInfo(): NativeRadioInfo | null {
  try {
    const raw = np()?.npRadio?.()
    if (typeof raw !== 'string' || raw.length < 3) return null
    const o = JSON.parse(raw) as Partial<NativeRadioInfo>
    return { raw: o.raw ?? '', artist: o.artist ?? '', song: o.song ?? '', art: o.art ?? '', behind: Number(o.behind) || 0, maxBack: Number(o.maxBack) || 0 }
  } catch {
    return null
  }
}

/** Retroceder la radio (segundos atrás del vivo; 0 = volver al vivo) */
export function nativeRadioSeek(back: number) {
  try {
    np()?.npRadioSeek?.(Math.max(0, Math.round(back)))
  } catch {}
}

/** Deja lista la conexión con una emisora (suena al instante al tocarla) */
export function nativeRadioWarm(url: string | undefined) {
  if (!url || !nativeRadioOn()) return
  try {
    np()?.npRadioWarm?.(url)
  } catch {}
}

/** Dirección del teléfono para una canción de la cola (null si no tiene) */
function srcFor(t: { id: string; audioUrl?: string; streamUrl?: string; description?: string }): string | null {
  if (t.streamUrl) return nativeRadioSrc(t.streamUrl)
  const b = base()
  if (!b) return null
  if (t.audioUrl) {
    if (/^https:\/\/([a-z0-9-]+\.)*archive\.org\//.test(t.audioUrl)) return `${b}/f?u=${encodeURIComponent(t.audioUrl)}`
    // Convertida de YouTube: la página la toca desde el teléfono (igual que aquí)
    const conv = t.audioUrl.match(/^\/api\/stream\?id=([A-Za-z0-9_-]{11})/)?.[1]
    if (conv) return `${b}/yt/${conv}`
    return t.audioUrl.startsWith(b) ? t.audioUrl : null
  }
  const yt = ytIdOf(t)
  return yt ? `${b}/yt/${yt}` : null
}

/**
 * La canción de la lista que el teléfono dice que suena (por su id, o por su video de YouTube: las
 * de álbumes lo guardan aparte). Si está la actual, esa; si no, la primera después de la actual
 */
function findTrack(queue: MusicVideo[], id: string, from: number, src?: string): number {
  // (una canción pendiente que la página ya buscó cambió de id: se reconoce por su video)
  const yt = src?.match(/\/yt\/([A-Za-z0-9_-]{11})/)?.[1]
  const k = findTrackId(queue, id, from)
  return k < 0 && yt && yt !== id ? findTrackId(queue, yt, from) : k
}
function findTrackId(queue: MusicVideo[], id: string, from: number): number {
  if (!id) return -1
  const bare = id.replace(/^yta-/, '')
  const is = (t: MusicVideo | undefined) => !!t && (t.id === id || t.id.replace(/^yta-/, '') === bare || ytIdOf(t) === bare)
  if (is(queue[from])) return from
  for (let i = from + 1; i < queue.length; i++) if (is(queue[i])) return i
  return queue.findIndex(is)
}

function metaOf(t: MusicVideo | undefined) {
  if (!t) return null
  // Radio: el nombre de la emisora tal cual
  if (t.streamUrl)
    return { id: t.id, yt: '', title: t.title, artist: t.channelTitle || '', album: '', artwork: t.thumbnail?.startsWith('http') ? t.thumbnail : '', liked: false }
  // (Igual que lo que la página manda a la notificación)
  return {
    id: t.id,
    // (su video de YouTube: el teléfono la puede volver a tocar con la app cerrada)
    yt: ytIdOf(t) ?? '',
    title: t.title.replace(/^[^-–]+[-–]\s*/, '') || t.title,
    artist: t.channelTitle || parseTrackMeta(t).artist,
    album: (t as { album?: string }).album || '',
    artwork: t.thumbnail?.startsWith('http') ? t.thumbnail : '',
    liked: useMusicStore.getState().isSaved(t.id),
  }
}

// ===== Lista que sigue: el teléfono la deja cargada (sin silencio) y sigue solo si la página duerme =====
/**
 * Canción de un disco o artista cuyo video aún no se buscó: el teléfono la busca él mismo (/p/…).
 * Antes ahí se cortaba la lista: con la app en segundo plano la canción terminaba y la música
 * quedaba en silencio hasta volver a la app (la página dormida era la que tenía que buscarla)
 */
function pendingSrc(t: MusicVideo): string | null {
  const p = t.pending
  const n = np() as (NP & { npPending?: () => boolean }) | null
  const b = base()
  if (!p || !b || typeof n?.npPending !== 'function') return null
  try {
    const json = JSON.stringify({ a: p.artist.slice(0, 120), t: p.title.slice(0, 200), d: Math.round(p.duration || 0) })
    const b64 = btoa(String.fromCharCode(...Array.from(new TextEncoder().encode(json))))
    return `${b}/p/${b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
  } catch {
    return null
  }
}

let upTimer = 0
function sendUpcoming() {
  const n = np()
  if (!n || !getNativePlayerPref()) return
  window.clearTimeout(upTimer)
  const run = () => {
    const st = useMusicStore.getState()
    const items: unknown[] = []
    // Con la página dormida, ella sigue en la canción donde quedó y el teléfono ya avanzó solo: la
    // lista se cuenta desde la que suena en el teléfono (antes, si la página cambiaba la cola
    // dormida, p. ej. al encontrar el video de una canción de un disco, le mandaba la lista desde la
    // vieja y el teléfono volvía a tocar canciones ya escuchadas)
    let at = st.currentIndex
    if (document.visibilityState === 'hidden') {
      try {
        const ps = JSON.parse(n.npState()) as State
        const k = ps.src ? findTrack(st.queue, ps.id, st.currentIndex, ps.src) : -1
        if (k > at) at = k
      } catch {}
    }
    // (sin las ocultas: la página las salta al pasar a la siguiente; si el teléfono tocaba una, al
    // volver a la app la página ponía otra y cortaba)
    let next = st.queue.slice(at + 1, at + 9).filter((t) => !isBlocked(t)).slice(0, 7)
    // Repetir todo: tras la última vuelve a la primera, las vueltas que haga falta (antes el
    // teléfono terminaba la lista y, con la página dormida, quedaba en silencio)
    if (st.repeatMode === 'all' && next.length < 7 && st.queue.length) {
      next = []
      for (let i = 1; i <= 7 + 7 && next.length < 7; i++) {
        const t = st.queue[(at + i) % st.queue.length]
        if (!isBlocked(t)) next.push(t)
      }
    }
    for (const t of next) {
      const src = srcFor(t) ?? pendingSrc(t)
      // Una que el teléfono no sabe sonar (radio en vivo, enlace externo): ahí se detiene
      if (!src) break
      items.push({ ...metaOf(t), src })
    }
    try {
      n.npUpcoming(JSON.stringify({ items, repeatOne: st.repeatMode === 'one', normalize: getNormalize() }))
    } catch {}
  }
  // Con la app fuera de la vista los relojes de la página van frenados (hasta un minuto): se manda
  // al momento, si no el teléfono podía terminar la canción sin saber cuál sigue
  if (document.visibilityState === 'hidden') run()
  else upTimer = window.setTimeout(run, 250)
}

// ===== «Siguiente» / «Anterior»: el teléfono cambia AL INSTANTE =====
// Antes la orden llegaba al teléfono recién cuando la página terminaba de dibujar la canción nueva
// (y pasaba por las protecciones de «recién abierta»): a veces el teléfono seguía con la anterior y
// había que pausar, tocar Siguiente y dar play. Ahora, apenas cambia la canción de la página, se le
// manda al teléfono; y a los 2,5 s se revisa que no siga en la que se dejó.
let guardTimer = 0
/** La persona pidió play fuera de la pantalla (widget, notificación, reloj): cuenta como un toque */
export const USER_PLAY_EVENT = 'cpn-user-play'
const bare = (u: string) => u.split('?')[0]
function switchPhone(oldSrc: string | null) {
  const n = np()
  if (!n || !getNativePlayerPref()) return
  const st = useMusicStore.getState()
  const cur = st.queue[st.currentIndex]
  if (!cur || cur.pending || (cur as { isVideo?: boolean }).isVideo) return
  const want = srcFor(cur)
  if (!want) return
  let now: State | null = null
  try {
    now = JSON.parse(n.npState()) as State
  } catch {}
  // El teléfono no tiene nada cargado (no se está usando ahora): lo hace la página como siempre
  if (!now || !now.src) return
  if (bare(now.src) !== bare(want)) {
    try {
      n.npSrc(want, cur.id, JSON.stringify(metaOf(cur)))
      if (st.isPlaying) n.npPlay()
    } catch {}
  }
  if (!oldSrc) return
  const old = bare(oldSrc)
  window.clearTimeout(guardTimer)
  guardTimer = window.setTimeout(() => {
    const s2 = useMusicStore.getState()
    const c2 = s2.queue[s2.currentIndex]
    if (!c2 || c2.pending) return
    const w2 = srcFor(c2)
    if (!w2 || bare(w2) === old) return
    let st2: State | null = null
    try {
      st2 = JSON.parse(n.npState()) as State
    } catch {}
    // Sigue en la que se dejó: se le manda otra vez la que corresponde
    if (!st2 || !st2.src || bare(st2.src) !== old) return
    try {
      n.npSrc(w2, c2.id, JSON.stringify(metaOf(c2)))
      if (s2.isPlaying) n.npPlay()
    } catch {}
  }, 2500)
}

let storeHooked = false
function hookStore() {
  if (storeHooked) return
  storeHooked = true
  let prev = useMusicStore.getState()
  useMusicStore.subscribe((s) => {
    if (s.queue !== prev.queue || s.currentIndex !== prev.currentIndex || s.repeatMode !== prev.repeatMode) sendUpcoming()
    const pc = prev.queue[prev.currentIndex]
    const nc = s.queue[s.currentIndex]
    // Cambió la canción de la página (no la misma con su video recién encontrado)
    if (nc && pc && nc.id !== pc.id && (s.currentIndex !== prev.currentIndex || s.queue !== prev.queue)) {
      const same = (ytIdOf(nc) && ytIdOf(nc) === ytIdOf(pc)) || (pc.pending && s.currentIndex === prev.currentIndex)
      if (!same) switchPhone(srcFor(pc))
    }
    prev = s
  })
}

/**
 * Convierte el <audio> del reproductor en control remoto del reproductor del teléfono.
 * Devuelve la función que lo deshace.
 */
export function installNativeFacade(el: HTMLMediaElement): () => void {
  const n = np()
  if (!n) return () => {}
  if ((el as unknown as { __np?: boolean }).__np) return () => {}
  ;(el as unknown as { __np?: boolean }).__np = true
  // Si el teléfono falla al conectarse (un error de la app), se sigue igual y se reintenta: antes
  // un error aquí dejaba el reproductor sin instalar y la música no sonaba
  const attach = (left: number) => {
    try {
      n.npAttach()
    } catch (e) {
      if (left > 0) window.setTimeout(() => attach(left - 1), 400)
      else reportError('np-attach', String((e as Error)?.message || e).slice(0, 200))
    }
  }
  attach(3)
  hookStore()

  const proto = HTMLMediaElement.prototype
  const d = (k: string) => Object.getOwnPropertyDescriptor(proto, k) ?? Object.getOwnPropertyDescriptor(HTMLElement.prototype, k) ?? Object.getOwnPropertyDescriptor(Element.prototype, k)
  const origSet = Element.prototype.setAttribute
  const origRemove = Element.prototype.removeAttribute
  const origGet = Element.prototype.getAttribute
  const origLoad = proto.load
  const origPlay = proto.play
  const origPause = proto.pause

  // Estado del control remoto
  let phone = false // la dirección actual suena en el teléfono
  let fsrc = ''
  let paused = true
  let volume = 1
  let muted = false
  let rate = 1
  let st: State | null = null
  let stAt = 0
  let seekingUntil = 0
  let readyFired = false
  let lastDur = -1
  let wasPlaying = false
  let lastErr = 0
  let lastEnd = 0
  let lastItem = -1
  let lastPause = -1
  let lastPlay = -1
  let errorObj: { code: number; message: string } | null = null
  // Pausa del «load()» (HTML pausa al recargar): si en seguida piden play, no se corta nada
  let loadPauseTimer = 0
  // Hasta cuándo se protege lo adoptado al armarse la página (ver más abajo)
  let adoptUntil = 0
  // La canción que tenía el teléfono al armarse la página no estaba en la cola (y cuál era)
  let adoptMiss = false
  let adoptItem = -1
  // Estaba en pausa al armarse la página (cuál pausa): el play automático de la página es viejo
  let adoptPause = -1

  // ===== El teléfono manda al volver a la app =====
  // Con la app en segundo plano la música la lleva el teléfono (avanza canciones, pausa por otra app,
  // play desde la notificación). Al volver, la página despierta con datos viejos y órdenes pendientes
  // (una pausa en cola, «canción nueva → al segundo 0», recargar el audio): eso era el micro corte y
  // la canción que volvía al principio. Mientras está escondida y hasta 6 s después de volver, nada
  // de la página pausa, recarga ni mueve el segundo de lo que suena en el teléfono, salvo que la
  // persona toque la pantalla
  let wakeUntil = 0
  let lastTickAt = performance.now()
  let gestureAt = 0
  const onGesture = () => {
    gestureAt = performance.now()
  }
  window.addEventListener('pointerdown', onGesture, true)
  window.addEventListener('keydown', onGesture, true)
  // (play pedido a propósito fuera de la pantalla: widget, notificación, reloj, botón de audífonos)
  window.addEventListener(USER_PLAY_EVENT, onGesture)
  const byUser = () => performance.now() - gestureAt < 1500
  const asleep = () => document.visibilityState === 'hidden' || performance.now() < wakeUntil
  /** El teléfono suena y la página no debe tocarlo (escondida o recién vuelta, sin toque de la persona) */
  const phoneInCharge = () => {
    if (!phone || byUser() || !asleep()) return false
    const s = performance.now() - stAt > 300 ? poll() : st
    // (solo si suena bien: cargando o trabado, la página sí puede recuperarlo)
    return !!s && s.pw && s.state === 3
  }
  const wake = () => {
    wakeUntil = performance.now() + 6000
  }
  /** Anota en el registro del teléfono (lo que se ve en «corte-al-volver») */
  const note = (what: string) => {
    try {
      ;(n as NP & { npNote?: (t: string) => void }).npNote?.(what)
    } catch {}
  }
  /**
   * Pausa que no es de la persona: la canción sigue marcada «sonando» en la app (la pausa de la
   * persona, el fin de la lista o el tope sin cuenta la marcan en pausa ANTES de pausar), nadie tocó
   * la pantalla y el teléfono suena bien. Son órdenes viejas o internas de la página (al volver a la
   * app pasaban justo después de los 6 s de protección: la música se cortaba y había que pelearla)
   */
  const strayPause = (where: string) => {
    if (byUser() || !useMusicStore.getState().isPlaying || castKind() === 'music') return false
    const s = poll()
    if (!s || !s.pw || s.state !== 3) return false
    note(`pausa de la página ignorada (${where}, sigue sonando)`)
    return true
  }

  const fire = (type: string) => el.dispatchEvent(new Event(type))

  const poll = () => {
    try {
      st = JSON.parse(n.npState()) as State
      stAt = performance.now()
    } catch {
      st = null
    }
    return st
  }

  /**
   * Volumen que de verdad recibe el teléfono. La página a veces deja SU reproductor en silencio a
   * propósito (traspaso del sonido entre teléfono y página, o mientras «suena» el video): con el
   * reproductor del teléfono ese reproductor ES el teléfono, y si el traspaso no terminaba o el
   * video no tenía sonido, la canción corría sin oírse nada con la app a la vista. Ahora el
   * teléfono solo queda en silencio si la persona lo silenció (o bajó el volumen a 0), o si hay otro
   * video sonando de verdad en la página
   */
  let sentVol = -1
  let askedSilence = false
  const effVolume = () => {
    const want = muted ? 0 : volume
    if (want > 0.001) return want
    const ms = useMusicStore.getState()
    if (ms.isMuted || ms.volume <= 0.001) return 0
    const other = Array.from(document.querySelectorAll('video, audio')).some(
      (v) => v !== el && !(v as HTMLMediaElement).paused && !(v as HTMLMediaElement).muted && (v as HTMLMediaElement).volume > 0 && (v as HTMLMediaElement).readyState >= 3
    )
    return other ? 0 : ms.volume
  }
  const sendVolume = () => {
    const v = effVolume()
    const asked = muted || volume <= 0.001
    if (v > 0 && asked && !askedSilence) note('silencio de la página ignorado (nadie más suena)')
    askedSilence = asked
    sentVol = v
    try {
      n.npVolume(v)
    } catch {}
  }

  /** Usar la página para esta dirección (no es del teléfono) */
  const toWeb = (src: string) => {
    if (phone) {
      try {
        n.npSrc('', '', null)
      } catch {}
    }
    phone = false
    fsrc = src
    if (src) origSet.call(el, 'src', src)
    else origRemove.call(el, 'src')
  }

  let clearTimer = 0
  const setSrc = (src: string) => {
    src = src || ''
    window.clearTimeout(clearTimer)
    // Sin dirección por un instante (la página busca la de la canción nueva): el teléfono sigue
    // sonando; si en 2 s no llega otra, se suelta
    if (!src && phone) {
      // Con la app fuera de la vista no se suelta nunca: el teléfono es lo único que puede sonar
      // (soltarlo lo dejaba mudo con la notificación corriendo)
      if (document.visibilityState === 'hidden') return
      clearTimer = window.setTimeout(() => {
        if (document.visibilityState === 'hidden') return
        // Una canción pendiente que el teléfono ya está tocando (la buscó él con la app dormida):
        // la página aún busca su video, pero no se suelta (sería cortarla)
        const s = useMusicStore.getState()
        const c = s.queue[s.currentIndex]
        if (c?.pending && st && (st.id === c.id || /\/p\/[\w-]+$/.test(noQuery(st.src)))) return
        toWeb('')
      }, 2000)
      return
    }
    if (!isPhoneSrc(src)) return toWeb(src)
    // Recién adoptado lo que sonaba: una dirección que no es la de la canción actual de la lista es
    // vieja (la página aún no se puso al día): no se carga (sería un corte)
    // Lo mismo al volver a la app: la dirección que ya suena en el teléfono no se vuelve a cargar
    if (phoneInCharge() && st?.src && noQuery(st.src) === noQuery(src)) {
      fsrc = st.src
      return
    }
    // (adoptada una canción que no está en la cola de la página: mientras el teléfono siga en ella,
    // nada de la página la cambia sin un toque)
    if (adoptMiss && phone && fsrc && noQuery(src) !== noQuery(fsrc) && !byUser() && (performance.now() < adoptUntil || poll()?.itemGen === adoptItem)) return
    if ((performance.now() < adoptUntil || phoneInCharge()) && phone && fsrc && noQuery(src) !== noQuery(fsrc) && !byUser()) {
      const s = useMusicStore.getState()
      const c = s.queue[s.currentIndex]
      const cs = c ? srcFor(c) : null
      if (!cs || noQuery(cs) !== noQuery(src)) return
    }
    if (!phone) {
      // Dejaba de sonar en la página: se suelta
      try {
        origPause.call(el)
      } catch {}
      if (origGet.call(el, 'src')) {
        origRemove.call(el, 'src')
        origLoad.call(el)
      }
    }
    phone = true
    const same = fsrc && noQuery(fsrc) === noQuery(src)
    const healthy = st && st.src && noQuery(st.src) === noQuery(src) && (st.state === 2 || st.state === 3) && !errorObj
    fsrc = src
    // La misma canción con otra dirección (reintentos de la página): si el teléfono la está
    // sonando bien, no se toca (sin corte)
    if (same && healthy) return
    errorObj = null
    readyFired = false
    lastDur = -1
    const s = useMusicStore.getState()
    const cur = s.queue[s.currentIndex]
    const curSrc = cur ? srcFor(cur) : null
    const meta = cur && curSrc && noQuery(curSrc) === noQuery(src) ? metaOf(cur) : null
    try {
      n.npSrc(src, meta?.id ?? cur?.id ?? '', meta ? JSON.stringify(meta) : null)
    } catch {}
    fire('loadstart')
    sendUpcoming()
  }

  const define = (k: string, get: () => unknown, set?: (v: never) => void) => {
    const od = d(k)
    Object.defineProperty(el, k, {
      configurable: true,
      get() {
        return phone ? get() : od?.get?.call(el)
      },
      set(v) {
        if (phone && set) set(v as never)
        else if (!phone && k === 'src') setSrc(String(v))
        else od?.set?.call(el, v)
      },
    })
  }

  const posNow = () => {
    // Al volver a la app la última lectura puede ser de hace minutos (página dormida): se pide
    // la posición real al teléfono, para que nadie la lea vieja y lleve la canción atrás
    if (performance.now() - stAt > 500 && performance.now() > seekingUntil) poll()
    if (!st) return 0
    let p = st.pos / 1000
    if (st.playing && !st.seeking && performance.now() > seekingUntil) p += ((performance.now() - stAt) / 1000) * rate
    return st.dur > 0 ? Math.min(p, st.dur / 1000) : p
  }

  define('src', () => fsrc, (v: string) => setSrc(String(v)))
  define('currentSrc', () => fsrc)
  define('paused', () => paused)
  define('ended', () => !!st && st.state === 4)
  define('duration', () => (st && st.dur > 0 ? st.dur / 1000 : NaN))
  define('readyState', () => (!st || !st.src ? 0 : st.state === 3 ? 4 : st.state === 4 ? 4 : st.dur > 0 ? 2 : 1))
  define('networkState', () => (st && st.state === 2 ? 2 : 1))
  define('seeking', () => performance.now() < seekingUntil || !!st?.seeking)
  define('error', () => errorObj)
  define('buffered', () => {
    const end = st ? st.buf / 1000 : 0
    return { length: end > 0 ? 1 : 0, start: () => 0, end: () => end }
  })
  define(
    'currentTime',
    () => posNow(),
    (v: number) => {
      const t = Math.max(0, Number(v) || 0)
      // Casi el mismo segundo en que va: no se toca (cada salto vacía lo cargado: un corte cortito)
      if (st && st.state === 3 && st.playing && Math.abs(t - posNow()) < 0.3) return
      // Recién adoptado: la página quiere «retomar» el segundo que tenía guardado (viejo); el
      // teléfono ya va donde corresponde y no se mueve
      if (performance.now() < adoptUntil - 5000 && Math.abs(t - posNow()) > 1) return
      // Escondida o recién vuelta: el segundo lo lleva el teléfono (la página lo tenía viejo o
      // quería empezar «la canción nueva» desde 0). Sí: repetir una canción que terminó
      if (phoneInCharge() && Math.abs(t - posNow()) >= 0.3) {
        const d = st && st.dur > 0 ? st.dur / 1000 : 0
        const repeat = t < 1 && d > 0 && posNow() > d - 3
        if (!repeat) return
      }
      try {
        n.npSeek(Math.round(t * 1000))
      } catch {}
      if (st) {
        st = { ...st, pos: t * 1000 }
        stAt = performance.now()
      }
      seekingUntil = performance.now() + 400
      fire('seeking')
      window.setTimeout(() => {
        fire('seeked')
        fire('timeupdate')
      }, 120)
    }
  )
  // Volumen y silencio: siempre se recuerdan (también al pasar de la página al teléfono)
  Object.defineProperty(el, 'volume', {
    configurable: true,
    get: () => volume,
    set(v: number) {
      volume = Math.min(1, Math.max(0, Number(v)))
      if (phone) sendVolume()
      else d('volume')?.set?.call(el, volume)
      fire('volumechange')
    },
  })
  Object.defineProperty(el, 'muted', {
    configurable: true,
    get: () => muted,
    set(v: boolean) {
      muted = !!v
      if (phone) sendVolume()
      else d('muted')?.set?.call(el, muted)
      fire('volumechange')
    },
  })
  Object.defineProperty(el, 'playbackRate', {
    configurable: true,
    get: () => rate,
    set(v: number) {
      rate = Number(v) || 1
      if (phone) {
        try {
          n.npSpeed(rate)
        } catch {}
      } else d('playbackRate')?.set?.call(el, rate)
    },
  })

  Object.defineProperty(el, 'setAttribute', {
    configurable: true,
    value(name: string, value: string) {
      if (name.toLowerCase() === 'src') return setSrc(String(value))
      return origSet.call(el, name, value)
    },
  })
  Object.defineProperty(el, 'removeAttribute', {
    configurable: true,
    value(name: string) {
      if (name.toLowerCase() === 'src') return setSrc('')
      return origRemove.call(el, name)
    },
  })
  Object.defineProperty(el, 'getAttribute', {
    configurable: true,
    value(name: string) {
      if (name.toLowerCase() === 'src' && phone) return fsrc
      return origGet.call(el, name)
    },
  })
  Object.defineProperty(el, 'load', {
    configurable: true,
    value() {
      if (!phone) return origLoad.call(el)
      // Escondida o recién vuelta: el teléfono suena bien, no se recarga nada (era un corte)
      if (phoneInCharge()) return
      // Como en HTML: recargar deja en pausa (si en seguida piden play, el teléfono no se corta)
      if (!paused) {
        paused = true
        window.clearTimeout(loadPauseTimer)
        loadPauseTimer = window.setTimeout(() => {
          if (paused && strayPause('recarga')) {
            paused = false
            return
          }
          if (paused) {
            try {
              n.npPause()
            } catch {}
          }
        }, 1500)
      }
      readyFired = false
      fire('loadstart')
    },
  })
  Object.defineProperty(el, 'play', {
    configurable: true,
    value() {
      if (!phone) return origPlay.call(el)
      window.clearTimeout(loadPauseTimer)
      // El teléfono quedó en pausa (la persona, audífonos desconectados u otra app con sonido) y la
      // página aún no se enteraba (dormida, recién vuelta a la app o recién armada): su play
      // automático es viejo. Como en YouTube Music, lo pausado sigue en pausa hasta que la persona
      // dé play (antes sonaba sola al volver a la app, o por el parlante). Un toque sí cuenta
      if (!byUser()) {
        const s1 = poll()
        const r = s1?.pauseReason
        const old = !!s1 && !s1.pw && ((s1.pauseGen > 0 && r !== 'page' && r !== 'end' && (s1.pauseGen !== lastPause || performance.now() < wakeUntil)) || (performance.now() < adoptUntil && s1.pauseGen === adoptPause))
        if (s1 && old) {
          note(`play de la página ignorado (pausa: ${r || 'al armarse la página'})`)
          tick()
          return Promise.resolve()
        }
      }
      const was = paused
      paused = false
      sendVolume()
      try {
        n.npPlay()
      } catch {}
      if (was) fire('play')
      return Promise.resolve()
    },
  })
  Object.defineProperty(el, 'pause', {
    configurable: true,
    value() {
      if (!phone) return origPause.call(el)
      window.clearTimeout(loadPauseTimer)
      const was = !paused
      // La página ya estaba en pausa y el teléfono empezó a sonar por su cuenta (play del widget, la
      // notificación, el auto o los audífonos) sin que la página se enterara aún: esta pausa es vieja
      // (cortaba el sonido un instante al despertar). Se deja sonando y la página se pone al día
      if (lastPlay >= 0) {
        const s0 = poll()
        // (también si la página creía que sonaba: una pausa que quedó en cola mientras otra app
        // tenía el sonido, y después se dio play en la notificación, es vieja)
        if (s0 && s0.pw && s0.playGen !== lastPlay && (!was || !byUser())) {
          tick()
          return
        }
      }
      // Recién vuelta a la app: una pausa que no pidió la persona no corta lo que suena
      if (was && performance.now() < wakeUntil && phoneInCharge()) {
        tick()
        return
      }
      if (was && strayPause('pausa')) {
        tick()
        return
      }
      paused = true
      try {
        n.npPause()
      } catch {}
      if (was) fire('pause')
    },
  })

  // La página se armó de nuevo (Android la cerró en segundo plano, se recargó sola con una versión
  // nueva de la web, o se reabrió la app) y el teléfono tiene una canción, SONANDO O EN PAUSA: se
  // adopta tal cual (la canción, el segundo y si está en pausa), sin recargar ni mover nada.
  // Antes solo si sonaba: en pausa, la página volvía a la canción y al segundo que tenía guardados
  // al irse a segundo plano (el teléfono ya había pasado a otras) y se los imponía al teléfono:
  // corte, otra canción, o la canción que iba terminando volvía a sonar
  const syncStore = () => {
    const s = poll() as (State & { t?: string; a?: string; art?: string }) | null
    if (!s || !s.src || !isPhoneSrc(s.src)) return
    const store = useMusicStore.getState()
    let k = findTrack(store.queue, s.id, store.currentIndex, s.src)
    // (sin «retomar» el segundo guardado: el teléfono ya va donde corresponde)
    const patch: Record<string, unknown> = { resumeAt: 0 }
    // No estaba en la cola guardada (la cola cambió con la página dormida): se agrega después de la
    // actual con el nombre que da el teléfono, para que la app muestre lo que de verdad suena
    const yt = s.src.match(/\/yt\/([A-Za-z0-9_-]{11})/)?.[1]
    if (k < 0 && yt && s.t) {
      const d = Math.round((s.dur || 0) / 1000)
      const track: MusicVideo = {
        id: yt,
        title: s.a ? `${s.a} - ${s.t}` : s.t,
        channelTitle: s.a || '',
        thumbnail: s.art || '',
        publishedAt: '',
        description: '',
        duration: d > 0 ? `${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}` : undefined,
      }
      const q = [...store.queue]
      k = Math.min(q.length, store.currentIndex + 1)
      q.splice(k, 0, track)
      patch.queue = q
    }
    adoptMiss = k < 0
    adoptItem = s.itemGen
    if (k >= 0) {
      patch.currentIndex = k
      patch.isVisible = true
      if (s.dur > 0) {
        patch.played = Math.min(1, s.pos / s.dur)
        patch.duration = s.dur / 1000
      }
    }
    if (store.isPlaying !== s.pw) patch.isPlaying = s.pw
    useMusicStore.setState(patch as never)
  }
  const s0 = poll()
  if (s0 && s0.src && (s0.state === 2 || s0.state === 3) && isPhoneSrc(s0.src)) {
    adoptUntil = performance.now() + 8000
    phone = true
    fsrc = s0.src
    paused = !s0.pw
    if (!s0.pw) adoptPause = s0.pauseGen
    lastItem = s0.itemGen
    lastPause = s0.pauseGen
    lastPlay = s0.playGen
    if (useMusicStore.getState().hasHydrated) syncStore()
    else {
      // Lo guardado (la cola y la canción de antes) se restaura después: recién ahí se alinea
      const unsub = useMusicStore.subscribe((st) => {
        if (!st.hasHydrated) return
        unsub()
        if (!byUser()) syncStore()
      })
    }
  }

  // La dirección que React ya le puso antes de esto
  const initial = origGet.call(el, 'src')
  if (initial) setSrc(initial)

  // ===== Lo que pasa en el teléfono → eventos del elemento =====
  const tick = () => {
    if (!el.isConnected) return stop()
    // La página estuvo dormida (no corría): recién despierta
    const nowT = performance.now()
    if (nowT - lastTickAt > 2000 && document.visibilityState === 'visible') {
      wake()
      shownAt = nowT
    }
    lastTickAt = nowT
    if (!phone) return
    const s = poll()
    if (!s) return
    const store = useMusicStore.getState()
    // (lo que puede cambiar sin aviso: el video de la página dejó de sonar, la persona quitó el silencio)
    if (s.pw && effVolume() !== sentVol) sendVolume()

    // Pasó a otra canción por su cuenta (terminó la anterior sin silencio, o los botones del
    // teléfono con la página dormida)
    if (lastItem < 0) lastItem = s.itemGen
    if (s.itemGen !== lastItem) {
      lastItem = s.itemGen
      if (s.itemReason !== 'page' && s.id) {
        const cur = store.queue[store.currentIndex]
        const k = findTrack(store.queue, s.id, store.currentIndex, s.src)
        if (cur && k >= 0 && k !== store.currentIndex) {
          fsrc = s.src
          readyFired = false
          // El teléfono pasó solo a otra canción: la página la sigue sin tocar lo que suena
          wake()
          if (s.itemReason === 'auto' && k === store.currentIndex + 1) {
            // Terminó la anterior: la página sigue su camino de siempre (historial, radio…)
            fire('ended')
          } else store.playIndex(k)
        }
      }
    }

    // Pausa o play que no pidió la página (botones del teléfono, audífonos desconectados, otra app)
    if (lastPause < 0) lastPause = s.pauseGen
    if (lastPlay < 0) lastPlay = s.playGen
    if (s.pauseGen !== lastPause) {
      lastPause = s.pauseGen
      if (!s.pw && !paused && s.pauseReason !== 'page' && s.pauseReason !== 'end') {
        // Primero la intención (así la página no lo toma como una interrupción a retomar)
        store.setIsPlaying(false)
        paused = true
        fire('pause')
      }
    }
    if (s.playGen !== lastPlay) {
      lastPlay = s.playGen
      if (s.pw && paused) {
        store.setIsPlaying(true)
        paused = false
        fire('play')
      }
    }

    if (s.dur > 0 && s.dur !== lastDur) {
      lastDur = s.dur
      fire('durationchange')
    }
    if (!readyFired && s.src && noQuery(s.src) === noQuery(fsrc) && (s.state === 3 || s.dur > 0)) {
      readyFired = true
      fire('loadedmetadata')
      fire('loadeddata')
      fire('canplay')
      fire('canplaythrough')
    }
    if (s.playing && !wasPlaying) fire('playing')
    if (!s.playing && wasPlaying && s.pw && s.state === 2) fire('waiting')
    watchCut(s)
    wasPlaying = s.playing

    if (lastErr === 0) lastErr = s.errGen || -1
    if (s.errGen > 0 && s.errGen !== lastErr) {
      lastErr = s.errGen
      errorObj = { code: 2, message: s.err || 'error' }
      fire('error')
    }
    if (lastEnd === 0) lastEnd = s.endGen || -1
    if (s.endGen > 0 && s.endGen !== lastEnd) {
      lastEnd = s.endGen
      // Terminó y no había otra cargada (fin de la cola, repetir una…)
      fire('timeupdate')
      if (!paused) {
        paused = true
        fire('pause')
      }
      fire('ended')
      return
    }
    if (s.playing || performance.now() < seekingUntil + 300) fire('timeupdate')
  }
  // Corte al volver a la app (sonaba y deja de sonar sin que nadie lo pause): se informa una vez,
  // con el registro del teléfono, para ver en el panel la causa exacta
  let shownAt = document.visibilityState === 'visible' ? performance.now() : 0
  let cutAt = 0
  let cutReported = false
  let lastCutGen = -1
  let lastAskGen = -1
  // Silencios en cualquier momento (también en segundo plano o con la app abierta hace rato): antes
  // solo se informaban en los 20 s después de volver a la app y los demás no se veían en el panel.
  // Uno cada 10 min como mucho, y hasta 6 por cada vez que se abre la app
  let anyAt = -Infinity
  let anyCount = 0
  const when = () =>
    document.visibilityState === 'hidden' ? 'en segundo plano' : shownAt && performance.now() - shownAt < 20000 ? 'al volver a la app' : 'con la app abierta'
  const reportAny = (what: string) => {
    if (performance.now() - anyAt < 10 * 60_000 || anyCount >= 6) return
    anyAt = performance.now()
    anyCount++
    report(`${what} ${when()}`)
  }
  const report = (what: string) => {
    let log = ''
    try {
      log = (n as unknown as { npEvents?: () => string }).npEvents?.() ?? ''
    } catch {}
    const head = `${/ (en segundo plano|al volver a la app|con la app abierta)$/.test(what) ? what : `${what} al volver a la app`} · `
    // (solo caben 500 letras: se dejan los eventos más recientes, que son los que explican el corte)
    let ev = log.split('; ')
    while (ev.length > 1 && head.length + ev.join('; ').length > 500) ev = ev.slice(1)
    reportError('corte-al-volver', (head + ev.join('; ')).slice(0, 500))
  }
  const watchCut = (s: State) => {
    // (silencio sin pausa que cuenta el teléfono: salida de sonido detenida o volumen en 0)
    const cg = (s as State & { cutGen?: number }).cutGen
    if (typeof cg === 'number') {
      const changed = lastCutGen >= 0 && cg !== lastCutGen
      lastCutGen = cg
      if (changed) return reportAny('Silencio sin pausa')
    }
    // (la persona pausó y siguió al tiro tras sonar un rato: a veces es porque no se oía nada)
    const ag = (s as State & { askGen?: number }).askGen
    if (typeof ag === 'number') {
      const changed = lastAskGen >= 0 && ag !== lastAskGen
      lastAskGen = ag
      if (changed) return reportAny('Pausa y play seguidos')
    }
    if (cutReported || !shownAt) return
    if (performance.now() - shownAt > 20000) {
      cutAt = 0
      return
    }
    if (!s.playing && wasPlaying && s.pw) cutAt = performance.now()
    else if (s.playing && cutAt) {
      const ms = performance.now() - cutAt
      cutAt = 0
      if (ms < 600) return
      cutReported = true
      report(`Corte de ${(ms / 1000).toFixed(1)} s`)
    } else if (!s.pw) cutAt = 0
  }
  let timer = window.setInterval(tick, 250)
  // El teléfono la llama en cada cambio (y cada segundo con la app fuera de la vista): así la página
  // reacciona al momento aunque Android tenga frenados sus relojes
  ;(window as unknown as { __cpnNpTick?: () => void }).__cpnNpTick = tick
  const onVis = () => {
    // Al volver a la app: primero se pone al día con el teléfono (antes que el resto de la página)
    if (document.visibilityState === 'visible') {
      wake()
      shownAt = performance.now()
      tick()
    }
  }
  // (en captura: corre antes que los avisos de la página, que traían órdenes viejas)
  document.addEventListener('visibilitychange', onVis, true)
  function stop() {
    window.clearInterval(timer)
    timer = 0
    const w = window as unknown as { __cpnNpTick?: () => void }
    if (w.__cpnNpTick === tick) delete w.__cpnNpTick
    document.removeEventListener('visibilitychange', onVis, true)
    window.removeEventListener('pointerdown', onGesture, true)
    window.removeEventListener('keydown', onGesture, true)
    window.removeEventListener(USER_PLAY_EVENT, onGesture)
  }
  return stop
}
