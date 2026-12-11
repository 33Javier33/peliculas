'use client'

import { NO_POSTER } from '@/lib/no-poster'
import { useChapters, chapterAt } from '@/lib/chapters'
import { ytIdOf } from '@/lib/pip'
import SyncNudge from '@/components/SyncNudge'
import { useTrackLiked } from '@/lib/track-liked'
import { useEffect, useRef, useState } from 'react'
import { Loader2, Maximize2, Minimize2, PictureInPicture2, X, Settings2, Check, Play, Pause, SkipBack, SkipForward, RotateCcw, RotateCw, ThumbsUp, Cast, Lock, LockOpen } from 'lucide-react'
import { useMusicStore } from '@/store/musicStore'
import { getVideoQuality, setVideoQuality, phoneVideoHeight, qualityLabel, VIDEO_QUALITIES, QUALITY_EVENT, type VideoQuality } from '@/lib/video-quality'
import { getNative } from '@/lib/native'
import { videoLag, AV_EVENT } from '@/lib/av-sync'

/**
 * Video de la canción como en YouTube Music: el sonido es SIEMPRE el de la canción (nunca se pausa
 * ni se cambia de reproductor) y el video es solo la imagen, sin sonido, pegada al segundo exacto
 * de la canción. Al bloquear el teléfono o volver a «Canción» solo deja de verse la imagen: la
 * música sigue igual, sin ningún corte.
 *
 * La imagen la entrega el propio teléfono (app de Android: /cv/ID, el mismo video que va a la TV).
 * Si no carga, `onFail` vuelve al video de YouTube de siempre.
 */
export function syncedVideoUrl(id: string, quality?: VideoQuality): string | null {
  try {
    const base = getNative()?.audioBase?.()
    // ?h=…: alto máximo según la calidad elegida (las APK anteriores llegan hasta 1080p)
    return base ? `${base}/cv/${id}?h=${phoneVideoHeight(quality ?? getVideoQuality())}` : null
  } catch {
    return null
  }
}

/** ¿Conexión lenta? (2G/3G o poca velocidad): la imagen tiene más tiempo para llegar */
const slowNet = () => {
  const c = (navigator as unknown as { connection?: { effectiveType?: string; downlink?: number; saveData?: boolean } }).connection
  return !!c && (!!c.saveData || /2g|3g/.test(c.effectiveType || '') || (!!c.downlink && c.downlink < 0.7))
}

/** Pantalla completa pedida (vale para el video que esté a la vista, también el de la canción siguiente) */
let vfsWanted = false

/** El audio de la canción (lo expone la barra del reproductor) */
const audioEl = () => (window as unknown as { __cpnAudioEl?: () => HTMLMediaElement | null }).__cpnAudioEl?.() ?? null

export default function SyncedVideo({
  videoId,
  onFail,
  onExpand,
  onFloat,
  onCloseFloat,
  fit = 'contain',
  bare = false,
}: {
  /** Sin botones encima (el que lo usa pone los suyos) */
  bare?: boolean
  /** cover: llena todo el espacio (en el reproductor grande); contain: el video entero */
  fit?: 'cover' | 'contain'
  videoId: string
  onFail: () => void
  onExpand?: () => void
  onFloat?: () => void
  onCloseFloat?: () => void
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  // Agrandar: la misma imagen a pantalla completa (sigue pegada a la canción, sin cortes)
  // Pantalla completa de TODA la página (el video de turno se estira a toda la pantalla): al pasar
  // a la siguiente canción el recuadro del video se cambia por otro y, si la pantalla completa era
  // del recuadro, se salía de ella. Así sigue en pantalla completa con las que vienen
  const fullscreen = () => {
    if (vfsWanted || document.fullscreenElement) {
      vfsWanted = false
      document.documentElement.classList.remove('cpn-vfs')
      setIsFs(false)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      return
    }
    vfsWanted = true
    document.documentElement.classList.add('cpn-vfs')
    setIsFs(true)
    document.documentElement.requestFullscreen?.().catch(() => {})
  }
  const failRef = useRef(onFail)
  failRef.current = onFail
  // Pantalla completa: controles propios (barra de tiempo, play, siguiente, me gusta, TV…) que
  // aparecen al tocar y se esconden solos a los 3,5 s
  const [isFs, setIsFs] = useState(() => vfsWanted)
  const [fsLocked, setFsLocked] = useState(false)
  useEffect(() => {
    // El video que entra (canción siguiente) sigue en pantalla completa si estaba puesta
    if (vfsWanted) setIsFs(true)
    const on = () => {
      if (document.fullscreenElement) return
      // Se salió (botón atrás del teléfono, gesto o el botón de salir)
      vfsWanted = false
      document.documentElement.classList.remove('cpn-vfs')
      setIsFs(false)
    }
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  // Calidad: la elegida aquí o en Configuración (todas las imágenes la siguen)
  const [quality, setQuality] = useState<VideoQuality>(() => getVideoQuality())
  const [qOpen, setQOpen] = useState(false)
  useEffect(() => {
    const on = (e: Event) => setQuality((e as CustomEvent<VideoQuality>).detail)
    window.addEventListener(QUALITY_EVENT, on)
    return () => window.removeEventListener(QUALITY_EVENT, on)
  }, [])
  // Si la imagen no llega (señal débil), se reintenta una vez en calidad liviana antes de rendirse
  const [lite, setLite] = useState(false)
  useEffect(() => setLite(false), [videoId, quality])
  const target = syncedVideoUrl(videoId, lite ? 'medium' : quality)
  // Arranque rápido (como YouTube): primero la imagen liviana (360p, carga al instante, también a
  // mitad de canción) y, sin cortar, se cambia a la calidad elegida apenas está lista y pegada a la
  // canción. Antes se esperaba la calidad alta desde el comienzo del video y tardaba mucho.
  const fastSrc = syncedVideoUrl(videoId, 'medium')
  const upgrade = !!target && !!fastSrc && target !== fastSrc
  const [shown, setShown] = useState<string | null>(() => (upgrade ? fastSrc : target))
  const [pending, setPending] = useState<string | null>(null)
  const lastIdRef = useRef(videoId)
  useEffect(() => {
    // Otro video: de nuevo el arranque rápido. Otra calidad (mismo video): se prepara aparte y
    // se cambia sin cortar la imagen
    if (lastIdRef.current !== videoId || !shown) {
      lastIdRef.current = videoId
      setShown(upgrade ? fastSrc : target)
      setPending(null)
    } else if (target && target !== shown) setPending(target)
    else setPending(null)
  }, [videoId, target]) // eslint-disable-line react-hooks/exhaustive-deps
  const src = shown
  // Cada imagen arranca directo en el segundo de la canción (#t=…): no carga desde el comienzo
  const startOf = useRef(new Map<string, string>())
  const withStart = (u: string) => {
    let v = startOf.current.get(u)
    if (!v) {
      const a = audioEl()
      const t = a && isFinite(a.currentTime) ? a.currentTime + (u === shown ? 0.3 : 1.2) : 0
      v = t > 1 ? `${u}#t=${t.toFixed(2)}` : u
      startOf.current.set(u, v)
      if (startOf.current.size > 6) startOf.current.delete(startOf.current.keys().next().value as string)
    }
    return v
  }
  const pendingRef = useRef<HTMLVideoElement>(null)
  // La calidad elegida, preparada por detrás: cuando está pegada a la canción pasa a verse
  useEffect(() => {
    if (!pending) return
    const v = pendingRef.current
    if (!v) return
    let good = 0
    const giveUp = setTimeout(() => setPending(null), slowNet() ? 40000 : 25000)
    const fail = () => setPending(null)
    v.addEventListener('error', fail)
    const tick = setInterval(() => {
      const a = audioEl()
      if (!a || v.readyState < 2 || document.visibilityState === 'hidden') return
      if (a.paused) {
        if (!v.paused) v.pause()
        return
      }
      if (v.seeking) return
      const d = v.currentTime - Math.max(0, a.currentTime - videoLag())
      if (d < -0.35 || d > 4) {
        try {
          v.currentTime = a.currentTime + 1.2
        } catch {}
        good = 0
        return
      }
      if (d > 0.1) {
        // Adelantada: espera a la música
        if (!v.paused) v.pause()
        good = 0
        return
      }
      if (v.paused) v.play()?.catch?.(() => {})
      v.playbackRate = d < -0.04 ? 1.15 : 1
      if (v.readyState >= 3 && Math.abs(d) <= 0.1) good++
      else good = 0
      // Pegada y fluida un momento: pasa a verse (la liviana se suelta)
      if (good >= 4) {
        clearInterval(tick)
        v.playbackRate = 1
        setShown(pending)
        setPending(null)
      }
    }, 80)
    return () => {
      clearTimeout(giveUp)
      clearInterval(tick)
      v.removeEventListener('error', fail)
    }
  }, [pending])
  // La liviana ya se ve: se empieza a preparar la elegida
  useEffect(() => {
    if (!ready || !upgrade || shown !== fastSrc || pending) return
    const t = setTimeout(() => setPending(target), 600)
    return () => clearTimeout(t)
  }, [ready, upgrade, shown, fastSrc, target, pending])

  useEffect(() => {
    const v = ref.current
    // (La que viene de prepararse por detrás ya está cargada y pegada: se ve sin esperar)
    setReady(!!v && v.readyState >= 2)
    if (!v || !src) return
    let failed = false
    const fail = () => {
      if (failed) return
      failed = true
      // Primer intento fallido: otra vez en 360p (pesa mucho menos); recién después se rinde
      if (!lite && src !== fastSrc && phoneVideoHeight(quality) > 360) setLite(true)
      else failRef.current()
    }
    // Si no muestra imagen a tiempo, se usa el video de YouTube (las calidades altas tienen más margen)
    const giveUp = setTimeout(() => {
      if (v.readyState < 2) fail()
    }, slowNet() ? 25000 : /h=(\d+)/.test(src) && Number(src.match(/h=(\d+)/)![1]) > 720 ? 20000 : 15000)
    v.addEventListener('error', fail)
    const onData = () => setReady(true)
    v.addEventListener('loadeddata', onData)

    // Pegado a la canción: si se corre, se corrige (saltos grandes con un salto; chicos acelerando o
    // frenando la imagen de a poco). La canción no se toca nunca.
    let seekingUntil = 0
    // Ajuste de la persona (Configuración → Sincronía de los videos). El retraso del audio del
    // teléfono NO se descuenta: Android ya lo considera al decir en qué segundo va la canción (al
    // descontarlo de nuevo la imagen quedaba atrasada)
    let lag = videoLag()
    const onOffset = () => (lag = videoLag())
    window.addEventListener(AV_EVENT, onOffset)
    // Cuánto tarda la imagen en reaparecer tras un salto (cargar y decodificar desde el cuadro
    // clave): se mide en cada salto y el siguiente salta eso más adelante, para caer justo. Con tope
    // de 1 s y cambiando de a poco (antes podía llegar a 2 s y, con el video ya cargado, la imagen
    // caía ADELANTADA a la música)
    let lead = 0.3
    let measureAfterSeek = false
    // Imagen adelantada: se congela hasta que la música la alcanza (nunca queda por delante)
    let holding = false
    const tick = setInterval(() => {
      const a = audioEl()
      if (!a || v.readyState < 1) return
      // Escondida (bloqueo, otra app) o canción en pausa: la imagen se detiene; el sonido sigue igual
      if (document.visibilityState === 'hidden' || a.paused) {
        holding = false
        if (!v.paused) v.pause()
        return
      }
      const now = performance.now()
      // Mientras busca o carga después de un salto, se espera (re-saltar lo atrasaba más)
      if (v.seeking || (now < seekingUntil && v.readyState < 3)) return
      const target = Math.max(0, a.currentTime - lag)
      const d = v.currentTime - target
      const ad = Math.abs(d)
      if (holding) {
        // La música llegó al cuadro congelado: sigue desde ahí, exacta
        if (d <= 0.02 || d > 4) {
          holding = false
          v.playbackRate = 1
          if (d > 4) {
            try {
              v.currentTime = target
            } catch {}
          }
          v.play()?.catch?.(() => {})
        }
        return
      }
      if (measureAfterSeek && v.readyState >= 3 && !v.paused) {
        // Lo que quedó corrido tras el salto corrige (de a poco) cuánto adelantar el próximo
        measureAfterSeek = false
        lead = Math.min(1, Math.max(0, lead - d * 0.6))
      }
      // Adelantada (hasta 4 s): se congela la imagen en vez de saltar
      if (d > 0.25 && d <= 4 && !v.paused) {
        holding = true
        v.pause()
        return
      }
      if (d < -0.35 || ad > 4 || v.paused) {
        try {
          v.currentTime = Math.max(0, target + lead)
        } catch {}
        v.playbackRate = 1
        seekingUntil = now + 3000
        measureAfterSeek = true
        if (v.paused) v.play()?.catch?.(() => {})
        return
      }
      // Diferencia chica: la imagen acelera o frena un poco hasta quedar justa
      v.playbackRate = ad <= 0.02 ? 1 : ad > 0.15 ? (d < 0 ? 1.25 : 0.8) : d < 0 ? 1.08 : 0.92
    }, 80)
    return () => {
      clearTimeout(giveUp)
      clearInterval(tick)
      window.removeEventListener(AV_EVENT, onOffset)
      v.removeEventListener('error', fail)
      v.removeEventListener('loadeddata', onData)
    }
  }, [src]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!src) failRef.current()
  }, [src])
  if (!src) return null

  // data-cpn-video: al salir de la app el teléfono lo pasa a la ventana flotante (como en PulsoMedia)
  return (
    <div ref={boxRef} data-synced-video data-cpn-video="" data-fs={isFs ? '' : undefined} className="absolute inset-0 bg-black">
      {!ready && (
        // Mientras llega el primer cuadro: la portada del video (difuminada) y una ruedita
        <span className="absolute inset-0 flex items-center justify-center overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`} alt="" className="absolute inset-0 w-full h-full object-cover scale-110 blur-md opacity-60" onError={(e) => (e.currentTarget.style.display = 'none')} />
          <Loader2 className="relative w-8 h-8 text-white/70 animate-spin" />
        </span>
      )}
      {/* La que se ve y, debajo e invisible, la de mejor calidad preparándose */}
      {[src, pending].filter((u): u is string => !!u).map((u) => (
        <video
          key={u}
          ref={u === src ? ref : pendingRef}
          src={withStart(u)}
          muted
          playsInline
          preload="auto"
          poster={NO_POSTER}
          className={`absolute inset-0 w-full h-full ${fit === 'cover' ? 'object-cover' : 'object-contain'} ${u === src && ready ? '' : 'opacity-0 pointer-events-none'}`}
          aria-label={u === src ? 'Video de la canción' : undefined}
          aria-hidden={u === src ? undefined : true}
        />
      ))}
      <div className={`absolute top-2 right-2 z-20 flex items-center gap-1.5 ${bare || (isFs && fsLocked) ? 'hidden' : ''}`}>
        <button
          onClick={() => setQOpen((o) => !o)}
          className="h-10 px-3 rounded-full bg-black/60 backdrop-blur-md text-white text-xs font-bold inline-flex items-center gap-1.5"
          aria-label={`Calidad del video: ${qualityLabel(quality)}`}
          aria-expanded={qOpen}
        >
          <Settings2 className="w-4 h-4" />
          {quality === 'auto' ? 'Auto' : qualityLabel(quality)}
        </button>
        {onFloat && (
          <button onClick={onFloat} className="w-10 h-10 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center" aria-label="Ventana flotante" title="Ventana flotante (sigue mientras usas la app)">
            <PictureInPicture2 className="w-5 h-5" />
          </button>
        )}
        {(
          <button onClick={onExpand ?? fullscreen} className="w-10 h-10 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center" aria-label="Agrandar">
            <Maximize2 className="w-5 h-5" />
          </button>
        )}
        {onCloseFloat && (
          <button onClick={onCloseFloat} className="w-10 h-10 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center" aria-label="Cerrar video (la canción sigue)">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>
      {isFs && <FullscreenControls onExit={fullscreen} onLock={setFsLocked} />}
      {qOpen && (
        <div className="absolute top-14 right-2 z-20 w-60 max-h-[calc(100%-4rem)] overflow-y-auto rounded-2xl bg-black/85 backdrop-blur-md border border-white/10 p-1.5 shadow-xl" role="menu" aria-label="Calidad del video">
          {VIDEO_QUALITIES.map((q) => (
            <button
              key={q.id}
              role="menuitemradio"
              aria-checked={q.id === quality}
              onClick={() => {
                setQOpen(false)
                if (q.id !== quality) setVideoQuality(q.id)
              }}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left ${q.id === quality ? 'bg-white/15' : 'hover:bg-white/10'}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-white text-sm font-semibold">{q.label}</span>
                <span className="block text-white/60 text-[11px] leading-tight">{q.desc}</span>
              </span>
              {q.id === quality && <Check className="w-4 h-4 text-white shrink-0" />}
            </button>
          ))}
          <SyncNudge dark />
        </div>
      )}
    </div>
  )
}

type Win = { __cpnTime?: () => { t: number; d: number; paused: boolean }; __cpnSeek?: (s: number) => void }
const fmtT = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = Math.floor(s % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`
}

/** Controles del video a pantalla completa (lo mismo que el reproductor) */
function FullscreenControls({ onExit, onLock }: { onExit: () => void; onLock: (v: boolean) => void }) {
  const [shown, setShown] = useState(true)
  const [time, setTime] = useState({ t: 0, d: 0 })
  const [drag, setDrag] = useState<number | null>(null)
  const hideRef = useRef<ReturnType<typeof setTimeout>>()
  // Candado: con la pantalla bloqueada los toques no hacen nada (nada se presiona sin querer); al
  // tocar aparece solo el candado unos segundos para desbloquear
  const [locked, setLocked] = useState(false)
  const [lockHint, setLockHint] = useState(false)
  useEffect(() => {
    onLock(locked)
    return () => onLock(false)
  }, [locked]) // eslint-disable-line react-hooks/exhaustive-deps
  const lockHintRef = useRef<ReturnType<typeof setTimeout>>()
  const video = useMusicStore((s) => s.queue[s.currentIndex])
  const isPlaying = useMusicStore((s) => s.isPlaying)
  const liked = useTrackLiked(video)
  // Capítulos (conciertos): qué canción suena y saltar a la siguiente
  const chapters = useChapters(video && !video.streamUrl ? ytIdOf(video) : null, time.d)
  const poke = () => {
    setShown(true)
    clearTimeout(hideRef.current)
    hideRef.current = setTimeout(() => setShown(false), 3500)
  }
  useEffect(() => {
    poke()
    return () => clearTimeout(hideRef.current)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const read = () => {
      const r = (window as unknown as Win).__cpnTime?.()
      if (r) setTime({ t: r.t, d: r.d })
    }
    read()
    const iv = setInterval(read, 500)
    return () => clearInterval(iv)
  }, [])
  const seek = (sec: number) => {
    ;(window as unknown as Win).__cpnSeek?.(Math.max(0, Math.min(time.d || sec, sec)))
    setTime((x) => ({ ...x, t: sec }))
    poke()
  }
  const act = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation()
    fn()
    poke()
  }
  const st = () => useMusicStore.getState()
  const title = video ? video.title.replace(/^[^-–]+[-–]\s*/, '') || video.title : ''
  const t = drag ?? time.t
  const btn = 'w-12 h-12 rounded-full flex items-center justify-center text-white active:bg-white/15'
  if (locked)
    return (
      <div
        className="absolute inset-0 z-[40]"
        onClick={() => {
          setLockHint(true)
          clearTimeout(lockHintRef.current)
          lockHintRef.current = setTimeout(() => setLockHint(false), 3000)
        }}
      >
        {lockHint && (
          <div className="absolute inset-x-0 top-6 flex flex-col items-center gap-2">
            <button
              onClick={(e) => {
                e.stopPropagation()
                setLocked(false)
                setLockHint(false)
                poke()
              }}
              className="w-14 h-14 rounded-full bg-white/90 text-black flex items-center justify-center shadow-lg"
              aria-label="Desbloquear la pantalla"
            >
              <LockOpen className="w-7 h-7" />
            </button>
            <span className="text-white text-xs font-semibold bg-black/60 rounded-full px-3 py-1">Toca el candado para desbloquear</span>
          </div>
        )}
      </div>
    )
  return (
    <div
      className={`absolute inset-0 z-[15] transition-opacity duration-200 ${shown ? 'opacity-100' : 'opacity-0'}`}
      onClick={() => (shown ? setShown(false) : poke())}
      onPointerMove={() => shown && poke()}
    >
      <div className={`absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/60 ${shown ? '' : 'pointer-events-none'}`} />
      {shown && (
        <>
          {/* Arriba: título y salir */}
          <div className="absolute top-0 inset-x-0 flex items-center gap-3 px-4 pt-3 pr-56" onClick={(e) => e.stopPropagation()}>
            <button onClick={act(onExit)} className={btn} aria-label="Salir de pantalla completa">
              <Minimize2 className="w-6 h-6" />
            </button>
            <button
              onClick={act(() => {
                setLocked(true)
                setShown(false)
              })}
              className={btn}
              aria-label="Bloquear la pantalla (para no tocar nada sin querer)"
            >
              <Lock className="w-6 h-6" />
            </button>
            <div className="min-w-0">
              <p className="text-white font-bold truncate">{title}</p>
              <p className="text-white/70 text-sm truncate">
                {(() => {
                  const ci = chapterAt(chapters, time.t)
                  return chapters.length && ci >= 0 ? `Canción ${ci + 1} de ${chapters.length} · ${chapters[ci].title}` : video?.channelTitle
                })()}
              </p>
            </div>
          </div>
          {/* Centro: anterior, −10 s, play/pausa, +10 s, siguiente */}
          <div className="absolute inset-0 flex items-center justify-center gap-4 sm:gap-8 pointer-events-none">
            <div className="flex items-center gap-4 sm:gap-8 pointer-events-auto">
              <button onClick={act(() => st().playPrev())} className={btn} aria-label="Anterior">
                <SkipBack className="w-7 h-7 fill-white" />
              </button>
              {chapters.length > 0 && (
                <button
                  onClick={act(() => {
                    const ci = chapterAt(chapters, time.t)
                    const i = ci <= 0 ? 0 : time.t - chapters[ci].start > 3 ? ci : ci - 1
                    seek(chapters[i].start)
                  })}
                  className="h-10 px-3 rounded-full bg-white/15 text-white text-xs font-bold"
                  aria-label="Canción anterior del video"
                >
                  ⏮ Canción
                </button>
              )}
              <button onClick={act(() => seek(time.t - 10))} className={btn} aria-label="Retroceder 10 segundos">
                <RotateCcw className="w-7 h-7" />
              </button>
              <button onClick={act(() => st().togglePlay())} className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center text-white" aria-label={isPlaying ? 'Pausar' : 'Reproducir'}>
                {isPlaying ? <Pause className="w-8 h-8" fill="currentColor" /> : <Play className="w-8 h-8 ml-1" fill="currentColor" />}
              </button>
              <button onClick={act(() => seek(time.t + 10))} className={btn} aria-label="Adelantar 10 segundos">
                <RotateCw className="w-7 h-7" />
              </button>
              {chapters.length > 0 && chapterAt(chapters, time.t) < chapters.length - 1 && (
                <button onClick={act(() => seek(chapters[chapterAt(chapters, time.t) + 1].start))} className="h-10 px-3 rounded-full bg-white/15 text-white text-xs font-bold" aria-label="Siguiente canción del video">
                  Canción ⏭
                </button>
              )}
              <button onClick={act(() => st().playNext())} className={btn} aria-label="Siguiente">
                <SkipForward className="w-7 h-7 fill-white" />
              </button>
            </div>
          </div>
          {/* Abajo: barra de tiempo, me gusta y TV */}
          <div className="absolute bottom-0 inset-x-0 px-4 pb-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3">
              <span className="text-white text-xs font-mono tabular-nums">{fmtT(t)}</span>
              <input
                type="range"
                min={0}
                max={Math.max(1, time.d)}
                step={0.5}
                value={Math.min(t, time.d || t)}
                onChange={(e) => {
                  setDrag(parseFloat(e.target.value))
                  poke()
                }}
                onPointerUp={(e) => {
                  seek(parseFloat(e.currentTarget.value))
                  setDrag(null)
                }}
                onTouchEnd={(e) => {
                  seek(parseFloat(e.currentTarget.value))
                  setDrag(null)
                }}
                onKeyUp={(e) => {
                  seek(parseFloat(e.currentTarget.value))
                  setDrag(null)
                }}
                className="flex-1 accent-[rgb(var(--acc-500))] h-1.5"
                aria-label="Avance del video"
              />
              <span className="text-white/80 text-xs font-mono tabular-nums">{fmtT(time.d)}</span>
              {video && (
                <button onClick={act(() => st().toggleSaved(video))} className={btn} aria-label={liked ? 'Quitar de Me gusta' : 'Me gusta'} aria-pressed={liked}>
                  <ThumbsUp className={`w-6 h-6 ${liked ? 'fill-white' : ''}`} />
                </button>
              )}
              <button
                onClick={act(() => {
                  // (la lista de TVs se ve fuera de la pantalla completa)
                  onExit()
                  setTimeout(() => window.dispatchEvent(new Event('cpn-open-cast')), 300)
                })}
                className={btn}
                aria-label="Transmitir a la TV"
              >
                <Cast className="w-6 h-6" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
