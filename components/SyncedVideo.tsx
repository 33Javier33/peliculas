'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Maximize2, PictureInPicture2, X, Settings2, Check } from 'lucide-react'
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
  const fullscreen = () => {
    const box = boxRef.current
    if (!box) return
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else box.requestFullscreen?.().catch(() => {})
  }
  const failRef = useRef(onFail)
  failRef.current = onFail
  // Calidad: la elegida aquí o en Configuración (todas las imágenes la siguen)
  const [quality, setQuality] = useState<VideoQuality>(() => getVideoQuality())
  const [qOpen, setQOpen] = useState(false)
  useEffect(() => {
    const on = (e: Event) => setQuality((e as CustomEvent<VideoQuality>).detail)
    window.addEventListener(QUALITY_EVENT, on)
    return () => window.removeEventListener(QUALITY_EVENT, on)
  }, [])
  const src = syncedVideoUrl(videoId, quality)

  useEffect(() => {
    setReady(false)
    const v = ref.current
    if (!v || !src) return
    let failed = false
    const fail = () => {
      if (failed) return
      failed = true
      failRef.current()
    }
    // Si no muestra imagen a tiempo, se usa el video de YouTube (las calidades altas tienen más margen)
    const giveUp = setTimeout(() => {
      if (v.readyState < 2) fail()
    }, /h=(\d+)/.test(src) && Number(src.match(/h=(\d+)/)![1]) > 720 ? 20000 : 12000)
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
    // clave): se mide en cada salto y el siguiente salta eso más adelante, para caer justo
    let lead = 0.35
    let measureAfterSeek = false
    const tick = setInterval(() => {
      const a = audioEl()
      if (!a || v.readyState < 1) return
      // Escondida (bloqueo, otra app) o canción en pausa: la imagen se detiene; el sonido sigue igual
      if (document.visibilityState === 'hidden' || a.paused) {
        if (!v.paused) v.pause()
        return
      }
      const now = performance.now()
      // Mientras busca o carga después de un salto, se espera (re-saltar lo atrasaba más)
      if (v.seeking || (now < seekingUntil && v.readyState < 3)) return
      const target = Math.max(0, a.currentTime - lag)
      const d = v.currentTime - target
      const ad = Math.abs(d)
      if (measureAfterSeek && v.readyState >= 3 && !v.paused) {
        // Lo que quedó corrido tras el salto corrige cuánto adelantar el próximo
        measureAfterSeek = false
        lead = Math.min(2, Math.max(0, lead - d))
      }
      if (ad > 0.35 || v.paused) {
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
  }, [src])

  useEffect(() => {
    if (!src) failRef.current()
  }, [src])
  if (!src) return null

  return (
    <div ref={boxRef} data-synced-video className="absolute inset-0 bg-black">
      {!ready && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="w-8 h-8 text-white/60 animate-spin" />
        </span>
      )}
      <video ref={ref} src={src} muted playsInline preload="auto" className={`absolute inset-0 w-full h-full ${fit === 'cover' ? 'object-cover' : 'object-contain'}`} aria-label="Video de la canción" />
      <div className={`absolute top-2 right-2 z-10 flex items-center gap-1.5 ${bare ? 'hidden' : ''}`}>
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
      {qOpen && (
        <div className="absolute top-14 right-2 z-20 w-56 rounded-2xl bg-black/85 backdrop-blur-md border border-white/10 p-1.5 shadow-xl" role="menu" aria-label="Calidad del video">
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
        </div>
      )}
    </div>
  )
}
