'use client'

import { nativePrefetchVideo } from '@/lib/native'
import { phoneVideoHeight, getVideoQuality } from '@/lib/video-quality'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSnapSwipe } from '@/lib/snap-swipe'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Search, Heart, Share2, Headphones, Loader2, ExternalLink, ArrowLeft } from 'lucide-react'
import { useMusicStore } from '@/store/musicStore'
import { withoutBlocked } from '@/store/blockStore'
import { useMyArtists, artistVideoRows, pickArtists, interleave, videoOf, type V, type Row } from '@/lib/music-videos-data'
import { withAppParam } from '@/lib/app-flavor'
import { getNative } from '@/lib/native'
import VideoAudioDownload from '@/components/VideoAudioDownload'
import { playAudioAt } from '@/store/miniStore'
import SyncedVideo, { syncedVideoUrl } from '@/components/SyncedVideo'
import { isNativeApp } from '@/lib/native'
import { readSession, writeSession } from '@/lib/session-cache'

// Videos para ti, en la barra de menú: a pantalla completa y en vertical (como YouTube Music), con los
// videos de tus artistas y de los parecidos. El que se ve suena; al terminar pasa solo al siguiente.
// A los 6 s del video que se ve, el siguiente ya queda cargado (en la app también se prepara su audio).

const YT_ORIGIN = /^https:\/\/(www\.)?youtube(-nocookie)?\.com$/
const PRELOAD_AT = 6 // segundos del video que se ve para preparar el siguiente

/** ¿El navegador ya dejó sonar la página (hubo un toque o clic)? Entonces el video puede arrancar con sonido */
const canSound = () => typeof navigator !== 'undefined' && !!(navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive

/** Videos de un canal (al tocar el nombre del canal): empieza por el video que se veía */
type ChannelFeed = { name: string; video: V | null }

export default function MusicFeedClient({ channel }: { channel?: ChannelFeed } = {}) {
  const router = useRouter()
  const mine = useMyArtists()
  // Los artistas se toman una vez por visita: dar ♥ no rehace la lista (ni salta al siguiente video)
  const [seed, setSeed] = useState<string[] | null>(null)
  useEffect(() => {
    if (!seed && mine.length) setSeed(mine)
  }, [mine, seed])
  // La lista se guarda durante la visita: al volver a la app (aunque Android haya recargado la
  // página) sigue la misma, no una nueva desde el principio
  const [videos, setVideos] = useState<V[]>(() => (channel ? (channel.video ? [channel.video] : []) : (typeof window !== 'undefined' && readSession<V[]>('cpn-feed')) || []))
  const [loading, setLoading] = useState(() => !!channel || !(typeof window !== 'undefined' && readSession<V[]>('cpn-feed')?.length))
  useEffect(() => {
    if (videos.length && !channel) writeSession('cpn-feed', videos)
  }, [videos, channel])
  // Al volver de un canal: el mismo video donde estabas (no desde el primero)
  const [active, setActive] = useState(() => {
    if (channel || typeof window === 'undefined') return 0
    const at = readSession<number>('cpn-feed-at') ?? 0
    return at > 0 && at < (readSession<V[]>('cpn-feed')?.length ?? 0) ? at : 0
  })
  useEffect(() => {
    if (!channel) writeSession('cpn-feed-at', active)
  }, [active, channel])
  // La imagen del video que sigue se deja lista mientras se ve este (aparece al instante al deslizar)
  useEffect(() => {
    const next = videos[active + 1]
    if (!next) return
    const t = setTimeout(() => nativePrefetchVideo(next.id, phoneVideoHeight(getVideoQuality())), 3000)
    return () => clearTimeout(t)
  }, [active, videos])
  // Hasta qué video está permitido cargar (el siguiente se habilita a los 6 s del que se ve)
  const [preloaded, setPreloaded] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  useSnapSwipe(boxRef)
  // Lo que elige el dedo manda: mientras deslizas (y unos segundos después) la pantalla no se
  // mueve sola a otro video, aunque el teléfono aún informe el anterior (antes te devolvía a él)
  const userAt = useRef(0)
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const mark = () => {
      userAt.current = performance.now()
      autoScrollUntil.current = 0
    }
    el.addEventListener('touchstart', mark, { passive: true })
    el.addEventListener('touchmove', mark, { passive: true })
    el.addEventListener('touchend', mark, { passive: true })
    el.addEventListener('wheel', mark, { passive: true })
    return () => {
      el.removeEventListener('touchstart', mark)
      el.removeEventListener('touchmove', mark)
      el.removeEventListener('touchend', mark)
      el.removeEventListener('wheel', mark)
    }
  }, [])
  const userRecent = () => performance.now() - userAt.current < 5000
  // Lo que se ve ahora (para pasar su audio a segundo plano)
  const activeRef = useRef(0)
  activeRef.current = active
  const live = useRef<{ v: V | null; t: number; playing: boolean; handed: boolean }>({ v: null, t: 0, playing: false, handed: false })
  // App de Android: como YouTube Music. El sonido es SIEMPRE el reproductor de la app (que sigue al
  // bloquear sin ningún corte) y cada video es solo la imagen, pegada a ese sonido
  const [native] = useState(() => typeof window !== 'undefined' && isNativeApp() && !!syncedVideoUrl('aaaaaaaaaaa'))
  const nativeRef = useRef(native)
  const adoptedRef = useRef(false)
  // Se vuelve a revisar qué suena cuando termina el movimiento automático de la pantalla
  const [recheck, setRecheck] = useState(0)
  // Mientras la pantalla se mueve sola (siguiendo lo que suena) no se cambia la canción por los
  // videos que pasan por el medio
  const autoScrollUntil = useRef(0)
  /** Lleva la pantalla al video [i] sin animación, reintentando hasta que quede (al recargar la
   * página la pantalla aún no tiene su alto y el primer intento no se movía) */
  const scrollToIndex = useCallback((i: number) => {
    let n = 0
    autoScrollUntil.current = performance.now() + 2500
    const t0 = performance.now()
    const go = () => {
      const el = boxRef.current
      // (si la persona ya tocó la pantalla, manda ella)
      if (!el || userAt.current > t0) return
      const h = el.clientHeight
      if (h > 0) el.scrollTo({ top: i * h })
      if ((h === 0 || Math.round(el.scrollTop / h) !== i) && n++ < 40) requestAnimationFrame(go)
    }
    go()
  }, [])
  useEffect(() => {
    if (active > 0) scrollToIndex(active)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Al salir de la app (pantalla bloqueada, otra app) el sonido pasa al reproductor de abajo,
  // que sí sigue en segundo plano. Al volver, el video retoma en el mismo segundo.
  useEffect(() => {
    const onVis = () => {
      // (con el sonido en el reproductor de la app no hay nada que traspasar al bloquear)
      if (nativeRef.current) return
      const L = live.current
      const frames = Array.from(document.querySelectorAll<HTMLIFrameElement>('.snap-y section iframe'))
      if (document.visibilityState === 'hidden') {
        if (!L.v || !L.playing) return
        frames.forEach((f) => f.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*'))
        L.handed = true
        playAudioAt(L.v, L.t)
        return
      }
      if (!L.handed || !L.v) return
      L.handed = false
      const w = window as unknown as { __cpnTime?: () => { t: number; d: number } }
      const a = w.__cpnTime?.()
      const t = a && a.d ? a.t : L.t
      useMusicStore.getState().setIsPlaying(false)
      const f = frames[activeRef.current]
      f?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [t, true] }), '*')
      f?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*')
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // Al abrir el feed se pausa la música del reproductor (no pueden sonar dos cosas)
  useEffect(() => {
    if (!nativeRef.current) useMusicStore.getState().setIsPlaying(false)
  }, [])

  // App: el video que se ve suena en el reproductor de la app (con los del feed a continuación)
  const currentId = useMusicStore((s) => (s.isVisible ? s.queue[s.currentIndex]?.id : undefined))
  // (se espera a que la app cargue lo que estaba sonando antes de decidir qué video poner)
  const hydrated = useMusicStore((s) => s.hasHydrated)
  useEffect(() => {
    if (!native || !hydrated) return
    const v = videos[active]
    if (!v) return
    const st = useMusicStore.getState()
    // Al volver a la sección con uno de SUS videos sonando: se sigue con ese, en el mismo segundo
    // (no se recarga desde el primero). Si suena otra cosa (una canción de la biblioteca, etc.),
    // la sección toma el control: la música se cambia al video que se ve, con su sonido
    if (!adoptedRef.current) {
      adoptedRef.current = true
      const cur = st.isVisible ? st.queue[st.currentIndex] : null
      const curId = cur?.id.replace(/^yta-/, '') ?? ''
      const idx0 = cur ? videos.findIndex((x) => x.id === curId) : -1
      if (idx0 >= 0) {
        if (idx0 !== active) {
          setActive(idx0)
          scrollToIndex(idx0)
        }
        return
      }
    }
    // Mientras la pantalla se mueve sola no se cambia la canción; al terminar se revisa de nuevo
    // (antes no se revisaba: quedaba a la vista un video mudo con la canción anterior sonando)
    const wait = autoScrollUntil.current - performance.now()
    if (wait > 0 && st.queue[st.currentIndex]?.id.replace(/^yta-/, '') !== v.id) {
      const t = setTimeout(() => setRecheck((n) => n + 1), wait + 50)
      return () => clearTimeout(t)
    }
    if (st.queue[st.currentIndex]?.id.replace(/^yta-/, '') === v.id) {
      if (!st.isPlaying) st.setIsPlaying(true)
      return
    }
    const items = videos.map(videoOf)
    // (sin aleatorio: el orden es el del feed)
    st.play(items, active)
    st.setIsPlaying(true)
  }, [native, active, videos, hydrated, recheck]) // eslint-disable-line react-hooks/exhaustive-deps
  // Cuando la canción termina, el reproductor pasa a la siguiente: el feed baja a ese video
  useEffect(() => {
    if (!native || !currentId) return
    const follow = (smooth: boolean) => {
      const id = useMusicStore.getState().queue[useMusicStore.getState().currentIndex]?.id.replace(/^yta-/, '')
      const i = videos.findIndex((x) => x.id === id)
      const el = boxRef.current
      if (i < 0 || !el) return
      // Recién deslizaste a otro video: no se vuelve atrás; suena el que elegiste
      if (userRecent() && i !== activeRef.current) {
        setRecheck((n) => n + 1)
        return
      }
      if (i !== activeRef.current) setActive(i)
      if (smooth) {
        autoScrollUntil.current = performance.now() + 1200
        el.scrollTo({ top: i * el.clientHeight, behavior: 'smooth' })
      } else scrollToIndex(i)
    }
    if (document.visibilityState === 'visible') follow(true)
    // Escondida no se mueve la pantalla: al volver va directo al video que suena
    const onVis = () => document.visibilityState === 'visible' && follow(false)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [native, currentId, videos]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cada visita elige otros artistas y otra búsqueda: la sección no sale siempre igual
  // Videos del canal: el que se veía primero y después los más vistos del canal
  useEffect(() => {
    if (!channel) return
    let alive = true
    const p = new URLSearchParams({ name: channel.name })
    if (channel.video) p.set('video', channel.video.id)
    fetch(`/api/youtube/channel-videos?${p.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d: { items?: V[] } | null) => {
        if (!alive) return
        setLoading(false)
        const first = channel.video
        const rest = withoutBlocked((d?.items ?? []).filter((x) => x.id !== first?.id))
        if (!rest.length) return
        const list = first ? [first, ...rest] : rest
        setVideos(list)
        // Lo que suena es el video que se veía: los del canal siguen a continuación (sin cortarlo)
        const st = useMusicStore.getState()
        const cur = st.isVisible ? st.queue[st.currentIndex] : null
        if (nativeRef.current && first && cur && cur.id.replace(/^yta-/, '') === first.id) {
          useMusicStore.setState({ queue: [cur, ...rest.map(videoOf)], currentIndex: 0 })
        }
      })
    return () => {
      alive = false
    }
  }, [channel])

  useEffect(() => {
    if (!seed || channel) return
    // (ya hay lista de esta visita: no se arma otra)
    if (readSession<V[]>('cpn-feed')?.length) return setLoading(false)
    if (!seed.length) return setLoading(false)
    let alive = true
    const names = pickArtists(seed)
    artistVideoRows(names, seed, (rows: Row[]) => {
      if (!alive) return
      setVideos(withoutBlocked(interleave(rows)).slice(0, 60))
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [seed]) // eslint-disable-line react-hooks/exhaustive-deps

  const goTo = useCallback((i: number) => {
    const el = boxRef.current
    if (!el || i < 0 || i >= videos.length) return
    el.scrollTo({ top: i * el.clientHeight, behavior: 'smooth' })
  }, [videos.length])

  const onAt = useCallback((i: number, t: number) => {
    if (t < PRELOAD_AT) return
    setPreloaded((p) => Math.max(p, Math.min(i + 1, videos.length - 1)))
    // En la app se prepara también el audio del siguiente (queda en el caché del teléfono)
    if (i + 1 < videos.length) {
      const n = getNative() as unknown as { prefetch?: (id: string) => void } | null
      n?.prefetch?.(videos[i + 1].id)
    }
  }, [videos])

  return (
    <div className="fixed inset-x-0 top-0 bottom-14 sm:bottom-0 z-[84] bg-black text-white">
      <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 bg-gradient-to-b from-black/80 to-transparent pointer-events-none">
        {channel ? (
          <div className="flex items-center gap-1 min-w-0 -ml-2">
            <button onClick={() => (history.length > 1 ? router.back() : router.push('/music/feed'))} className="pointer-events-auto w-10 h-10 flex items-center justify-center shrink-0" aria-label="Volver">
              <ArrowLeft className="w-6 h-6" />
            </button>
            <div className="min-w-0">
              <p className="font-bold text-sm truncate">{channel.name}</p>
              <p className="text-xs text-white/70">Videos del canal</p>
            </div>
          </div>
        ) : (
          <p className="font-bold text-sm">Videos para ti</p>
        )}
        <Link href="/music/videos" className="pointer-events-auto w-10 h-10 rounded-full bg-black/50 flex items-center justify-center" aria-label="Buscar videos y géneros">
          <Search className="w-5 h-5" />
        </Link>
      </div>

      {loading && (
        <div className="absolute inset-0 flex items-center justify-center text-slate-300">
          <Loader2 className="w-7 h-7 animate-spin" />
        </div>
      )}
      {!loading && videos.length === 0 && channel && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="text-lg font-semibold">No se encontraron videos de este canal</p>
          <button onClick={() => router.back()} className="mt-2 text-violet-300 underline text-sm">Volver</button>
        </div>
      )}
      {!loading && videos.length === 0 && !channel && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="text-lg font-semibold">Aún no hay videos para ti</p>
          <p className="text-slate-400 text-sm">Sigue artistas o guarda canciones en tu biblioteca y aquí aparecen sus videos.</p>
          <Link href="/music/videos" className="mt-2 text-violet-300 underline text-sm">Buscar videos</Link>
        </div>
      )}

      <div
        ref={boxRef}
        className="h-full w-full overflow-y-scroll touch-pan-y snap-y snap-mandatory overscroll-contain [scrollbar-width:none]"
        onScroll={(e) => {
          // (mientras la pantalla se mueve sola hasta el video que suena, no cuenta como elegir otro)
          if (performance.now() < autoScrollUntil.current) return
          const el = e.currentTarget
          const i = Math.round(el.scrollTop / el.clientHeight)
          if (i !== active) setActive(i)
        }}
      >
        {videos.map((v, i) => (
          <FeedItem
            key={v.id}
            v={v}
            isActive={i === active}
            // Se monta el que se ve y el siguiente cuando ya se llegó a los 6 s
            mounted={i === active || (i === active + 1 && preloaded >= i)}
            onAt={(t) => onAt(i, t)}
            onInfo={(t, p) => {
              if (i !== activeRef.current) return
              live.current.v = v
              if (t != null) live.current.t = t
              if (p != null) live.current.playing = p
            }}
            native={native}
            onEnded={() => goTo(i + 1)}
            onChannel={
              channel || !v.channel
                ? undefined
                : () => router.push(`/music/feed/canal?nombre=${encodeURIComponent(v.channel)}&v=${v.id}&t=${encodeURIComponent(v.title.slice(0, 200))}`)
            }
            onSong={() => {
              useMusicStore.getState().play([videoOf(v)], 0)
              useMusicStore.getState().setIsPlaying(true)
              router.push('/music')
            }}
          />
        ))}
      </div>
    </div>
  )
}

function FeedItem({
  v,
  isActive,
  mounted,
  onAt,
  onInfo,
  onEnded,
  onSong,
  onChannel,
  native = false,
}: {
  /** Tocar el nombre del canal: sus videos */
  onChannel?: () => void
  /** App: solo imagen, pegada al sonido del reproductor de la app */
  native?: boolean
  v: V
  isActive: boolean
  mounted: boolean
  onAt: (t: number) => void
  onInfo: (t: number | null, playing: boolean | null) => void
  onEnded: () => void
  onSong: () => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [loaded, setLoaded] = useState(false)
  const [paused, setPaused] = useState(false)
  const [blocked, setBlocked] = useState(false)
  // Con sonido si el navegador ya lo permite (hubo un toque antes en la página)
  const sound = useRef(canSound())
  const saved = useMusicStore((s) => s.saved.some((t) => t.id === v.id))
  const toggleSaved = useMusicStore((s) => s.toggleSaved)
  const [shareNote, setShareNote] = useState('')
  // Callbacks al día sin reconectar el mensaje de YouTube
  const cb = useRef({ onAt, onEnded, isActive, onInfo })
  cb.current = { onAt, onEnded, isActive, onInfo }

  const post = (func: string, args: unknown[] = []) => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*')
  // App: pausa y play van al reproductor de la app (el sonido)
  const appPlaying = useMusicStore((s) => s.isPlaying)
  const [nativeFailed, setNativeFailed] = useState(false)
  const [noImage, setNoImage] = useState(false)
  useEffect(() => setNoImage(false), [v.id])
  const asImage = native && !nativeFailed

  // Al ser el que se ve: suena y arranca (con sonido si ya se permite). El reproductor a veces ignora
  // una orden que llega antes de estar listo: se repite hasta que confirme que está sonando
  const playing = useRef(false)
  useEffect(() => {
    if (!isActive || !loaded) return
    ;(getNative() as unknown as { prefetch?: (id: string) => void } | null)?.prefetch?.(v.id)
    playing.current = false
    setPaused(false)
    let tries = 0
    const go = () => {
      if (playing.current || tries++ > 20) return clearInterval(iv)
      if (sound.current || canSound()) {
        sound.current = true
        post('unMute')
      }
      post('playVideo')
    }
    const iv = setInterval(go, 500)
    go()
    return () => clearInterval(iv)
  }, [isActive, loaded]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!YT_ORIGIN.test(e.origin) || e.source !== frame.current?.contentWindow) return
      let d: { event?: string; info?: { playerState?: number; currentTime?: number } | number }
      try {
        d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
      } catch {
        return
      }
      if (d.event === 'onError') return setBlocked(true)
      if (d.event !== 'infoDelivery' || typeof d.info !== 'object' || !d.info) return
      const { playerState, currentTime } = d.info
      if (!cb.current.isActive) return
      cb.current.onInfo(typeof currentTime === 'number' ? currentTime : null, typeof playerState === 'number' ? playerState === 1 : null)
      if (typeof currentTime === 'number') cb.current.onAt(currentTime)
      if (playerState === 1) playing.current = true
      if (playerState === 2) setPaused(true)
      if (playerState === 1) setPaused(false)
      if (playerState === 0) cb.current.onEnded()
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  // El primer toque en la página da el permiso de sonido: a partir de ahí todos suenan
  const unlock = () => {
    sound.current = true
  }

  const share = async () => {
    const url = withAppParam(`${window.location.origin}/play/${v.id}`)
    try {
      if (navigator.share) await navigator.share({ title: v.title, url })
      else {
        await navigator.clipboard.writeText(url)
        setShareNote('Enlace copiado')
        setTimeout(() => setShareNote(''), 2000)
      }
    } catch {}
  }

  // Se decide al abrir el reproductor de este video (si ya hubo un toque, arranca con sonido)
  const src = useMemo(() => {
    const withSound = sound.current || canSound()
    if (withSound) sound.current = true
    return `https://www.youtube-nocookie.com/embed/${v.id}?enablejsapi=1&autoplay=0&playsinline=1&controls=0&rel=0&modestbranding=1&hl=es${withSound ? '' : '&mute=1'}&origin=${encodeURIComponent(typeof window !== 'undefined' ? window.location.origin : '')}`
  }, [mounted, v.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="relative h-full w-full snap-start snap-always bg-black overflow-hidden" aria-label={v.title} onPointerDownCapture={unlock}>
      <div className="absolute inset-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`} alt="" className="absolute inset-0 w-full h-full object-cover opacity-60" />
        {asImage && isActive && (
          <div className="absolute inset-0">
            <SyncedVideo
              videoId={v.id}
              fit="cover"
              bare
              onFail={() => setNoImage(true)}
            />
            {/* Sin imagen (señal débil): la carátula y sigue la canción de la app (el sonido nunca
                pasa al video de YouTube: eso traía el lag y los cortes al bloquear) */}
            {noImage && (
              <div className="absolute inset-0 z-[5] bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`} alt="" className="absolute inset-0 w-full h-full object-cover opacity-70" />
                <p className="absolute left-4 right-4 top-1/3 text-center text-white text-sm font-semibold drop-shadow">No se pudo cargar la imagen del video (señal débil). Sigue la canción.</p>
              </div>
            )}
          </div>
        )}
        {mounted && !asImage && (
          <iframe
            ref={frame}
            key={v.id}
            src={src}
            title={v.title}
            allow="autoplay; encrypted-media; picture-in-picture"
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border-0"
            style={{ width: 'max(100vw, 177.78dvh)', height: 'max(100dvh, 56.25vw)', pointerEvents: 'none' }}
            onLoad={() => {
              setLoaded(true)
              frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*')
            }}
          />
        )}
      </div>

      {/* Tocar: pausa o sigue */}
      <button
        className="absolute inset-0 z-10"
        aria-label={(asImage ? !appPlaying : paused) ? 'Seguir el video' : 'Pausar el video'}
        onClick={() => {
          unlock()
          if (asImage) return useMusicStore.getState().setIsPlaying(!appPlaying)
          post(paused ? 'playVideo' : 'pauseVideo')
          setPaused(!paused)
        }}
      />
      {(asImage ? !appPlaying : paused) && isActive && !blocked && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <span className="w-16 h-16 rounded-full bg-black/50 flex items-center justify-center">
            <Headphones className="w-7 h-7" />
          </span>
        </div>
      )}
      {!loaded && mounted && !blocked && !asImage && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-white/80" />
        </div>
      )}
      {blocked && (
        <div className="absolute inset-x-0 top-1/3 z-10 px-8 text-center">
          <p className="font-semibold">Este video no se puede ver aquí</p>
          <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-2 text-violet-300 text-sm underline">
            <ExternalLink className="w-4 h-4" /> Abrir en YouTube
          </a>
        </div>
      )}

      <div className="absolute right-3 bottom-28 z-20 flex flex-col items-center gap-5">
        <Action label={saved ? 'Quitar de tu biblioteca' : 'Guardar en tu biblioteca'} onClick={() => toggleSaved(videoOf(v))} active={saved}>
          <Heart className={`w-6 h-6 ${saved ? 'fill-violet-300 text-violet-300' : ''}`} />
        </Action>
        <VideoAudioDownload id={v.id} title={v.title} channelTitle={v.channel} compact className="!h-12 !w-12 !bg-black/45" />
        <Action label="Escuchar solo el audio" onClick={onSong}>
          <Headphones className="w-6 h-6" />
        </Action>
        <Action label="Compartir" onClick={share}>
          <Share2 className="w-6 h-6" />
        </Action>
      </div>
      {shareNote && <p className="absolute right-3 bottom-[260px] z-20 rounded-full bg-black/70 px-3 py-1 text-xs">{shareNote}</p>}

      <div className="absolute left-0 right-20 bottom-6 z-20 px-4 pointer-events-none">
        <p className="font-bold text-base leading-tight line-clamp-2 drop-shadow">{v.title}</p>
        {onChannel ? (
          <button onClick={onChannel} className="pointer-events-auto mt-0.5 -mx-1 px-1 py-1 max-w-full text-left text-slate-200 text-sm font-semibold truncate drop-shadow underline decoration-white/30 underline-offset-4 active:opacity-70" aria-label={`Ver los videos del canal ${v.channel}`}>
            {v.channel} ›
          </button>
        ) : (
          <p className="text-slate-300 text-sm truncate mt-1 drop-shadow">{v.channel}</p>
        )}
      </div>
    </section>
  )
}

function Action({ label, onClick, active = false, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className={`flex flex-col items-center gap-1 text-xs font-semibold drop-shadow ${active ? 'text-violet-300' : 'text-white'}`}>
      <span className="w-12 h-12 rounded-full bg-black/45 backdrop-blur flex items-center justify-center">{children}</span>
    </button>
  )
}
