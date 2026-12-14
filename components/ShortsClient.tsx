'use client'

import { NO_POSTER } from '@/lib/no-poster'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSnapSwipe } from '@/lib/snap-swipe'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Heart, MessageCircle, Share2, MoreVertical, Play, Loader2, VolumeX, Volume2, EyeOff, X, Repeat1, ChevronsDown } from 'lucide-react'
import { useMusicStore, parseTrackMeta } from '@/store/musicStore'
import { useAppFlavor } from '@/lib/app-flavor'
import { getNative, nativePrefetch, nativePrefetchVideo } from '@/lib/native'
import { compactNum } from '@/lib/yt-social'
import { shareLink } from '@/lib/share'
import CommentsSheet from '@/components/CommentsSheet'
import type { Short } from '@/lib/shorts'

// Shorts: videos cortos verticales, uno por pantalla, deslizando hacia arriba (como YouTube).
// - App de Android: suena y se ve con el reproductor de la app (audio + imagen del teléfono,
//   juntos), nunca con el reproductor de YouTube.
// - Web: el reproductor de YouTube (en el navegador no hay otra forma de ver el video).
// - Al entrar se pausa la música (no se quita: sigue en el reproductor).
// - Temas: lo que escuchas (tus artistas) mezclado con lo más visto y temas generales.

const SEEN_KEY = 'cpn-shorts-seen'
const HIDDEN_KEY = 'cpn-shorts-hidden'
const LIKED_KEY = 'cpn-shorts-liked'
// Al terminar: pasar solo al siguiente (por defecto) o repetir el mismo
const AUTO_KEY = 'cpn-shorts-auto'
// Alto máximo de la imagen: 720p vertical con Wi-Fi; con datos móviles (o sin saberlo) 480p, que
// pesa ~3 veces menos y aparece mucho antes
const H = (() => {
  if (typeof navigator === 'undefined') return 1280
  const c = (navigator as unknown as { connection?: { type?: string; effectiveType?: string; saveData?: boolean } }).connection
  if (c?.saveData || c?.type === 'cellular' || c?.effectiveType === '2g' || c?.effectiveType === '3g') return 854
  return c?.type === 'wifi' || c?.type === 'ethernet' ? 1280 : 854
})()

const readSet = (k: string): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(k) || '[]') as string[])
  } catch {
    return new Set()
  }
}
const writeSet = (k: string, s: Set<string>, max = 600) => {
  try {
    localStorage.setItem(k, JSON.stringify(Array.from(s).slice(-max)))
  } catch {}
}

/** País del teléfono (idioma «es-CL» → CL); vacío si no lo dice (el servidor usa el de la conexión) */
function userRegion(): string {
  if (typeof navigator === 'undefined') return ''
  for (const l of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const m = l?.match(/^[a-z]{2,3}-([A-Z]{2})$/i)
    if (m && m[1].toUpperCase() !== 'US') return m[1].toUpperCase()
  }
  return ''
}
function countryNameEs(cc: string): string {
  if (!cc) return ''
  try {
    return new Intl.DisplayNames(['es'], { type: 'region' }).of(cc) || ''
  } catch {
    return ''
  }
}

const GENERAL_MEDIA = ['', 'humor', 'curiosidades', 'películas', 'series', 'fútbol', 'recetas', 'animales', 'tecnología', 'viajes']
const GENERAL_MUSIC = ['', 'música', 'cover acústico', 'guitarra', 'batería', 'en vivo concierto', 'detrás de cámaras canción', 'karaoke']

/** Artistas que más escuchas (para que los Shorts tengan que ver contigo) */
function myArtists(): string[] {
  const st = useMusicStore.getState()
  const count = new Map<string, number>()
  for (const t of [...st.history.slice(0, 80), ...st.saved.slice(0, 80)]) {
    const a = (parseTrackMeta(t).artist || '').trim()
    if (a && a.length < 40 && !/desconocido|various|varios/i.test(a)) count.set(a, (count.get(a) || 0) + 1)
  }
  return Array.from(count.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([a]) => a)
}

function shuffle<T>(a: T[]): T[] {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

/** Canal abierto al tocar el @ de un Short: sus Shorts, empezando por el que se veía */
type ChannelView = { id?: string; name: string; first: Short }

export default function ShortsClient({ channel, onClose }: { channel?: ChannelView; onClose?: () => void } = {}) {
  const router = useRouter()
  const params = useSearchParams()
  const music = useAppFlavor() === 'music'
  const [list, setList] = useState<Short[]>([])
  const [active, setActive] = useState(0)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [muted, setMuted] = useState(false)
  const [comments, setComments] = useState<Short | null>(null)
  const [menu, setMenu] = useState<Short | null>(null)
  const [liked, setLiked] = useState<Set<string>>(new Set())
  const [autoNext, setAutoNext] = useState(true)
  const [autoHint, setAutoHint] = useState<string | null>(null)
  // Shorts de un canal (encima de estos; «atrás» vuelve aquí, al mismo Short)
  const [channelView, setChannelView] = useState<ChannelView | null>(null)
  const openChannel = (s: Short) => {
    if (channel || !s.channel) return
    try {
      history.pushState({ ...(history.state || {}), shortsChannel: 1 }, '')
    } catch {}
    setChannelView({ id: s.channelId, name: s.channel, first: s })
  }
  useEffect(() => {
    if (channel) return
    const pop = () => setChannelView(null)
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [channel])
  const closeChannel = () => {
    if ((history.state as { shortsChannel?: number } | null)?.shortsChannel) history.back()
    else setChannelView(null)
  }
  useEffect(() => {
    try {
      setAutoNext(localStorage.getItem(AUTO_KEY) !== '0')
    } catch {}
  }, [])
  const toggleAuto = () => {
    const v = !autoNext
    setAutoNext(v)
    try {
      localStorage.setItem(AUTO_KEY, v ? '1' : '0')
    } catch {}
    setAutoHint(v ? 'Al terminar pasa al siguiente' : 'Al terminar se repite')
    setTimeout(() => setAutoHint(null), 1800)
  }
  const scroller = useRef<HTMLDivElement>(null)
  useSnapSwipe(scroller)
  const seeds = useRef<{ q: string; next?: string; done?: boolean }[]>([])
  const seedAt = useRef(0)
  const have = useRef(new Set<string>())
  const busy = useRef(false)

  // Temas: tus artistas mezclados con temas generales
  useEffect(() => {
    setLiked(readSet(LIKED_KEY))
    if (channel) {
      seeds.current = [{ q: '' }]
      return
    }
    const mine = myArtists()
    const general = shuffle(music ? GENERAL_MUSIC : GENERAL_MEDIA)
    // De tu país (p. ej. Chile): humor y lo viral de allá, mezclado con lo demás
    const country = countryNameEs(userRegion())
    if (country) general.splice(1, 0, ...(music ? [`música ${country}`] : [`humor ${country}`, `viral ${country}`]))
    const mixed: string[] = ['']
    const pool = [...shuffle(mine), ...general.filter((g) => g)]
    // Más de tus artistas en PulsoMusic; en PulsoMedia, más temas generales
    for (let i = 0; i < pool.length; i++) mixed.push(pool[i])
    seeds.current = Array.from(new Set(mixed)).map((q) => ({ q }))
  }, [music, channel])

  const loadMore = useCallback(async () => {
    if (busy.current || !seeds.current.length) return
    busy.current = true
    setLoading(true)
    const hidden = readSet(HIDDEN_KEY)
    const seen = readSet(SEEN_KEY)
    const got: Short[] = []
    // Dos temas por vez (se van alternando)
    for (let tries = 0; tries < seeds.current.length && got.length < 8; tries++) {
      const s = seeds.current[seedAt.current++ % seeds.current.length]
      if (s.done) continue
      const rg = userRegion()
      const more = s.next ? `&next=${encodeURIComponent(s.next)}` : ''
      const u = channel
        ? `/api/shorts?channel=${encodeURIComponent(channel.id || '')}&name=${encodeURIComponent(channel.name)}${more}`
        : `/api/shorts?q=${encodeURIComponent(s.q)}${more}${rg ? `&region=${rg}` : ''}`
      const d = await fetch(u)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as { items?: Short[]; next?: string } | null
      if (!d) continue
      s.next = d.next
      if (!d.next) s.done = true
      const fresh = (d.items ?? []).filter((x) => !have.current.has(x.id) && !hidden.has(x.id))
      // Los ya vistos van al final (se muestran solo si no hay otros); los de un canal, en su orden
      if (!channel) fresh.sort((a, b) => Number(seen.has(a.id)) - Number(seen.has(b.id)))
      for (const x of channel ? fresh : fresh.slice(0, 6)) {
        have.current.add(x.id)
        got.push(x)
      }
    }
    busy.current = false
    setLoading(false)
    if (got.length) setList((l) => [...l, ...(channel ? got : shuffle(got))])
    else setFailed((f) => f || have.current.size === 0)
  }, [channel])

  // Primera carga (con el Short compartido primero, si vino en el enlace)
  useEffect(() => {
    if (channel) {
      have.current.add(channel.first.id)
      setList([channel.first])
    }
    const v = channel ? null : params?.get('v')
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) {
      have.current.add(v)
      fetch(`/api/youtube/details?ids=${v}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { items?: { id: string; snippet?: { title?: string; channelTitle?: string; channelId?: string } }[] } | null) => {
          const it = d?.items?.[0]
          setList((l) => [{ id: v, title: it?.snippet?.title || '', channel: it?.snippet?.channelTitle || '', channelId: it?.snippet?.channelId, thumbnail: `https://i.ytimg.com/vi/${v}/oar2.jpg`, seconds: 0 }, ...l])
        })
        .catch(() => setList((l) => [{ id: v, title: '', channel: '', thumbnail: `https://i.ytimg.com/vi/${v}/oar2.jpg`, seconds: 0 }, ...l]))
    }
    const t = setTimeout(loadMore, 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Al entrar se pausa la música (sigue en el reproductor, no se quita)
  useEffect(() => {
    const st = useMusicStore.getState()
    if (st.isPlaying) st.setIsPlaying(false)
    if (channel) return
    document.documentElement.setAttribute('data-shorts', '')
    return () => document.documentElement.removeAttribute('data-shorts')
  }, [channel])
  // Si la música vuelve a sonar (play en la notificación), el Short se pausa
  const [musicOn, setMusicOn] = useState(false)
  useEffect(() => useMusicStore.subscribe((s) => setMusicOn(s.isPlaying)), [])

  // ¿Cuál se ve? (el que ocupa la pantalla)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const on = () => {
      const i = Math.round(el.scrollTop / Math.max(1, el.clientHeight))
      setActive((a) => (a === i ? a : i))
    }
    el.addEventListener('scroll', on, { passive: true })
    return () => el.removeEventListener('scroll', on)
  }, [])

  // Cerca del final: más Shorts. El que sigue se deja listo en el teléfono
  useEffect(() => {
    if (list.length && active >= list.length - 4) loadMore()
    const cur = list[active]
    if (cur) {
      const seen = readSet(SEEN_KEY)
      seen.add(cur.id)
      writeSet(SEEN_KEY, seen)
    }
    for (const n of list.slice(active + 1, active + 3)) {
      nativePrefetch(n.id)
      nativePrefetchVideo(n.id, H)
    }
    // Música que volvió a sonar: al pasar a otro Short se pausa de nuevo
    const st = useMusicStore.getState()
    if (st.isPlaying) st.setIsPlaying(false)
  }, [active, list, loadMore])

  const toggleLike = (s: Short) => {
    const n = new Set(liked)
    if (n.has(s.id)) n.delete(s.id)
    else n.add(s.id)
    setLiked(n)
    writeSet(LIKED_KEY, n, 2000)
  }
  const hide = (s: Short) => {
    const h = readSet(HIDDEN_KEY)
    h.add(s.id)
    writeSet(HIDDEN_KEY, h, 2000)
    setMenu(null)
    // Pasa al siguiente
    const el = scroller.current
    if (el) el.scrollTo({ top: (active + 1) * el.clientHeight, behavior: 'smooth' })
  }
  // Terminó el que se ve: al siguiente
  const goNext = (i: number) => {
    const el = scroller.current
    if (el && i === active) el.scrollTo({ top: (i + 1) * el.clientHeight, behavior: 'smooth' })
  }
  const share = (s: Short) => shareLink(s.title || 'Short', s.channel, `${location.origin}/shorts?v=${s.id}`).catch(() => {})

  const native = useMemo(() => (typeof window !== 'undefined' ? getNative()?.audioBase?.() || null : null), [])

  return (
    <div className={`fixed inset-x-0 top-0 bottom-14 sm:bottom-0 ${channel ? 'z-[100]' : 'z-[84]'} bg-black`}>
      <div ref={scroller} className="h-full overflow-y-scroll touch-pan-y snap-y snap-mandatory [scrollbar-width:none] overscroll-contain">
        {list.map((s, i) => (
          <section key={s.id} className="relative h-full w-full snap-start snap-always flex items-center justify-center overflow-hidden">
            {Math.abs(i - active) <= 1 ? (
              <ShortPlayer short={s} active={i === active && !musicOn && !comments && !channelView} native={native} muted={muted} loop={!autoNext} onEnded={() => goNext(i)} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.thumbnail} onError={thumbFallback} alt="" className="absolute inset-0 w-full h-full object-cover opacity-60" loading="lazy" />
            )}
            {/* Abajo: canal y título */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 pb-5 pt-24 px-4 pr-20 bg-gradient-to-t from-black/80 via-black/30 to-transparent">
              {s.channel ? (
                <button
                  onClick={() => openChannel(s)}
                  disabled={!!channel}
                  className="pointer-events-auto -mx-1 px-1 py-1 text-left text-white font-bold text-[15px] drop-shadow active:opacity-70 disabled:active:opacity-100"
                  aria-label={channel ? `Canal ${s.channel}` : `Ver los Shorts del canal ${s.channel}`}
                >
                  @{s.channel.replace(/\s+/g, '')}
                </button>
              ) : null}
              <p className="mt-1 text-white/95 text-sm leading-snug line-clamp-2 drop-shadow">{s.title}</p>
              {s.views ? <p className="mt-1 text-white/70 text-xs">{compactNum(s.views)} vistas</p> : null}
            </div>
            {/* Derecha: acciones */}
            <div className="absolute right-2 bottom-6 flex flex-col items-center gap-5 text-white">
              <Action label={liked.has(s.id) ? 'Te gusta' : s.likes ? compactNum(s.likes + (liked.has(s.id) ? 1 : 0)) : 'Me gusta'} onClick={() => toggleLike(s)} aria={liked.has(s.id) ? 'Quitar me gusta' : 'Me gusta'}>
                <Heart className={`w-7 h-7 ${liked.has(s.id) ? 'fill-red-500 text-red-500' : ''}`} />
              </Action>
              <Action label="Comentarios" onClick={() => setComments(s)} aria="Comentarios">
                <MessageCircle className="w-7 h-7" />
              </Action>
              <Action label="Compartir" onClick={() => share(s)} aria="Compartir">
                <Share2 className="w-7 h-7" />
              </Action>
              <Action label="" onClick={() => setMenu(s)} aria="Más opciones">
                <MoreVertical className="w-7 h-7" />
              </Action>
            </div>
          </section>
        ))}
        {(loading || !list.length) && (
          <section className="h-full w-full snap-start flex flex-col items-center justify-center gap-3 text-slate-300">
            {failed && !list.length ? (
              <>
                <p className="text-sm">No se pudieron cargar los Shorts.</p>
                <button
                  onClick={() => {
                    setFailed(false)
                    seeds.current.forEach((s) => (s.done = false))
                    loadMore()
                  }}
                  className="h-10 px-5 rounded-full bg-white text-black text-sm font-bold"
                >
                  Reintentar
                </button>
              </>
            ) : (
              <Loader2 className="w-8 h-8 animate-spin" />
            )}
          </section>
        )}
      </div>

      {/* Arriba: volver, título y sonido */}
      <div className="absolute top-0 inset-x-0 pt-[max(env(safe-area-inset-top),10px)] px-2 flex items-center gap-1 bg-gradient-to-b from-black/60 to-transparent pb-6 pointer-events-none">
        <button onClick={() => (onClose ? onClose() : history.length > 1 ? router.back() : router.push(music ? '/music' : '/'))} className="pointer-events-auto w-11 h-11 flex items-center justify-center text-white" aria-label="Volver">
          <ArrowLeft className="w-6 h-6" />
        </button>
        {channel ? (
          <div className="flex-1 min-w-0">
            <h1 className="text-white text-lg font-black font-display truncate">@{channel.name.replace(/\s+/g, '')}</h1>
            <p className="text-white/70 text-xs -mt-0.5">Shorts del canal</p>
          </div>
        ) : (
          <h1 className="flex-1 text-white text-xl font-black font-display">Shorts</h1>
        )}
        <button onClick={toggleAuto} className="pointer-events-auto h-11 px-2 flex items-center gap-1 text-white" aria-label={autoNext ? 'Pasa solo al siguiente: tocar para repetir cada Short' : 'Se repite: tocar para pasar solo al siguiente'} aria-pressed={autoNext}>
          {autoNext ? <ChevronsDown className="w-6 h-6" /> : <Repeat1 className="w-6 h-6" />}
          <span className="text-xs font-semibold">{autoNext ? 'Siguiente' : 'Repetir'}</span>
        </button>
        <button onClick={() => setMuted((m) => !m)} className="pointer-events-auto w-11 h-11 flex items-center justify-center text-white" aria-label={muted ? 'Activar sonido' : 'Silenciar'}>
          {muted ? <VolumeX className="w-6 h-6" /> : <Volume2 className="w-6 h-6" />}
        </button>
      </div>

      {autoHint && (
        <p className="absolute top-[calc(env(safe-area-inset-top)+64px)] left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-4 py-2 text-white text-sm font-semibold pointer-events-none">{autoHint}</p>
      )}
      {comments && (
        <div className="relative z-[130]">
          <CommentsSheet item={comments.id} ytId={comments.id} title={comments.title} artist={comments.channel} thumbnail={comments.thumbnail} isPlaying={false} onTogglePlay={() => setComments(null)} onClose={() => setComments(null)} />
        </div>
      )}
      {channelView && <ShortsClient channel={channelView} onClose={closeChannel} />}
      {menu && (
        <div className="fixed inset-0 z-[130] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Opciones del Short">
          <button className="absolute inset-0 bg-black/60" onClick={() => setMenu(null)} aria-label="Cerrar" />
          <div className="relative w-full max-w-md rounded-t-3xl bg-surface-1 border border-white/10 p-3 pb-[max(env(safe-area-inset-bottom),16px)]">
            <p className="px-3 py-2 text-white font-semibold text-sm line-clamp-2">{menu.title}</p>
            <button onClick={() => hide(menu)} className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left text-slate-200 hover:bg-white/5">
              <EyeOff className="w-5 h-5" /> No me interesa
            </button>
            <button onClick={() => setMenu(null)} className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left text-slate-400 hover:bg-white/5">
              <X className="w-5 h-5" /> Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Sin miniatura vertical: la normal del video */
const thumbFallback = (e: React.SyntheticEvent<HTMLImageElement>) => {
  const img = e.currentTarget
  if (img.src.includes('/oar2.jpg')) img.src = img.src.replace('/oar2.jpg', '/hqdefault.jpg')
}

function Action({ children, label, onClick, aria }: { children: React.ReactNode; label: string; onClick: () => void; aria: string }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-1 drop-shadow-lg active:scale-95" aria-label={aria}>
      <span className="w-12 h-12 rounded-full bg-black/25 backdrop-blur-sm flex items-center justify-center">{children}</span>
      {label && <span className="text-[11px] font-semibold">{label}</span>}
    </button>
  )
}

/**
 * Un Short. App: el audio y la imagen los da el teléfono (como el video de las canciones), en
 * bucle y juntos. Web: el reproductor de YouTube. Tocar pausa o sigue.
 */
function ShortPlayer({ short, active, native, muted, loop, onEnded }: { short: Short; active: boolean; native: string | null; muted: boolean; loop: boolean; onEnded: () => void }) {
  const endedRef = useRef(onEnded)
  endedRef.current = onEnded
  const audio = useRef<HTMLAudioElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [paused, setPaused] = useState(false)
  const [ready, setReady] = useState(false)
  const [pct, setPct] = useState(0)
  const [flash, setFlash] = useState<'play' | 'pause' | null>(null)
  // Imagen o sonido que no llegan: se piden otra vez (dirección nueva). Si la imagen sigue sin
  // llegar, el Short suena igual con su miniatura (antes quedaba la ruedita girando para siempre)
  const [vTry, setVTry] = useState(0)
  const [aTry, setATry] = useState(0)
  const [noVideo, setNoVideo] = useState(false)
  const [sounding, setSounding] = useState(false)
  useEffect(() => {
    if (!native || !active || ready || noVideo) return
    const t1 = setTimeout(() => setVTry((n) => Math.max(n, 1)), 7000)
    const t2 = setTimeout(() => setNoVideo(true), 16000)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [native, active, ready, noVideo])
  useEffect(() => {
    if (!native || !active || sounding || paused) return
    const t1 = setTimeout(() => setATry((n) => Math.max(n, 1)), 9000)
    // Sin sonido ni imagen después de 20 s: se pasa al siguiente (no se queda pegado)
    const t2 = setTimeout(() => {
      if (!ready) endedRef.current()
    }, 20000)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [native, active, sounding, paused, ready])
  // Al cambiar la dirección, se vuelve a dar play si está en pantalla
  useEffect(() => {
    if (!native || !active || paused) return
    audio.current?.play().catch(() => {})
    video.current?.play().catch(() => {})
  }, [vTry, aTry]) // eslint-disable-line react-hooks/exhaustive-deps

  // Solo suena el que está en pantalla
  useEffect(() => {
    setPaused(false)
  }, [active])
  useEffect(() => {
    const a = audio.current
    const v = video.current
    if (!native || !a) return
    const want = active && !paused
    if (want) {
      a.play().catch(() => {})
      v?.play().catch(() => {})
    } else {
      a.pause()
      v?.pause()
    }
    if (!active) {
      try {
        a.currentTime = 0
        if (v) v.currentTime = 0
      } catch {}
    }
  }, [active, paused, native])
  useEffect(() => {
    if (audio.current) audio.current.muted = muted
  }, [muted])
  // La imagen sigue al sonido
  useEffect(() => {
    if (!native) return
    const iv = setInterval(() => {
      const a = audio.current
      const v = video.current
      if (!a || !v || !isFinite(a.currentTime)) return
      if (a.duration > 0) setPct(a.currentTime / a.duration)
      if (Math.abs(v.currentTime - a.currentTime) > 0.25 && v.readyState >= 2) v.currentTime = a.currentTime
      if (!a.paused && v.paused) v.play().catch(() => {})
    }, 250)
    return () => clearInterval(iv)
  }, [native])

  const tap = () => {
    setPaused((p) => {
      setFlash(p ? 'play' : 'pause')
      return !p
    })
    setTimeout(() => setFlash(null), 600)
  }

  // Web: el reproductor de YouTube avisa cuando termina (estado 0)
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    if (native || !active || loop) return
    const on = (e: MessageEvent) => {
      if (!/youtube\.com$/.test(new URL(e.origin).hostname) || e.source !== frame.current?.contentWindow) return
      try {
        const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
        if ((d?.event === 'onStateChange' && d.info === 0) || (d?.event === 'infoDelivery' && d.info?.playerState === 0)) endedRef.current()
      } catch {}
    }
    window.addEventListener('message', on)
    return () => window.removeEventListener('message', on)
  }, [native, active, loop])
  const listen = () => {
    try {
      frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: short.id }), '*')
    } catch {}
  }

  if (!native) {
    // Web: YouTube (solo el que está en pantalla, para que no suenen dos)
    return (
      <div className="absolute inset-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={short.thumbnail} onError={thumbFallback} alt="" className="absolute inset-0 w-full h-full object-cover" />
        {active && (
          <iframe
            ref={frame}
            onLoad={listen}
            key={`${short.id}-${muted}-${loop}`}
            src={`https://www.youtube.com/embed/${short.id}?autoplay=1&playsinline=1&enablejsapi=1${loop ? `&loop=1&playlist=${short.id}` : ''}&controls=0&modestbranding=1&rel=0&mute=${muted ? 1 : 0}`}
            title={short.title}
            allow="autoplay; encrypted-media; picture-in-picture"
            className="absolute inset-0 w-full h-full"
          />
        )}
      </div>
    )
  }

  return (
    <button type="button" onClick={tap} className="absolute inset-0 w-full h-full block cursor-pointer" aria-label={paused ? 'Reproducir' : 'Pausar'}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={short.thumbnail} onError={thumbFallback} alt="" className={`absolute inset-0 w-full h-full object-cover transition-opacity ${ready ? 'opacity-0' : 'opacity-100'}`} />
      <video
        ref={video}
        src={`${native}/cv/${short.id}?h=${H}${vTry ? `&r=${vTry}` : ''}`}
        poster={NO_POSTER}
        muted
        playsInline
        loop={loop}
        preload="auto"
        onPlaying={() => setReady(true)}
        onError={() => (vTry < 1 ? setVTry(1) : setNoVideo(true))}
        className={`absolute inset-0 w-full h-full object-cover ${noVideo ? 'hidden' : ''}`}
      />
      <audio
        ref={audio}
        src={`${native}/yt/${short.id}${aTry ? `?r=${aTry}` : ''}`}
        loop={loop}
        preload="auto"
        onPlaying={() => setSounding(true)}
        onError={() => aTry < 2 && setATry((n) => n + 1)}
        onEnded={() => active && endedRef.current()}
      />
      {!ready && !noVideo && active && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="w-9 h-9 text-white/80 animate-spin" />
        </span>
      )}
      {(flash || (paused && active)) && (
        <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="w-20 h-20 rounded-full bg-black/40 flex items-center justify-center">
            {paused ? <Play className="w-10 h-10 text-white fill-white ml-1" /> : <span className="w-8 h-8 flex gap-2 justify-center"><span className="w-2.5 bg-white rounded-sm" /><span className="w-2.5 bg-white rounded-sm" /></span>}
          </span>
        </span>
      )}
      {/* Avance */}
      <span className="absolute left-0 right-0 bottom-0 h-[3px] bg-white/20">
        <span className="block h-full bg-white" style={{ width: `${pct * 100}%` }} />
      </span>
    </button>
  )
}
