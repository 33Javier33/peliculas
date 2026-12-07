'use client'

import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Play, Pause, X, ListPlus, ArrowUpRight, Loader2, Check } from 'lucide-react'
import { useMusicStore } from '@/store/musicStore'
import { loadAudioCandidates, orderCandidates } from '@/lib/audio-candidates'
import type { MusicVideo } from '@/lib/youtube-music'

// Vista previa: una canción tocada desde un texto (la historia del artista, «Sobre la canción»)
// suena en este reproductor pequeño SIN reemplazar lo que se estaba escuchando. Lo de antes
// solo se pausa; al cerrar la vista previa vuelve a sonar donde iba. Desde aquí se puede pasar
// al reproductor (suena ahora y después sigue tu lista) o dejarla en la cola.

interface PreviewState {
  track: MusicVideo | null
  open: (t: MusicVideo) => void
  close: () => void
}
export const usePreviewStore = create<PreviewState>((set) => ({
  track: null,
  open: (track) => set({ track }),
  close: () => set({ track: null }),
}))
export const openPreview = (t: MusicVideo) => usePreviewStore.getState().open(t)

const fmt = (s: number) => (isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00')

export default function PreviewPlayer() {
  const track = usePreviewStore((s) => s.track)
  const close = usePreviewStore((s) => s.close)
  const audioRef = useRef<HTMLAudioElement>(null)
  const [urls, setUrls] = useState<string[]>([])
  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(0)
  const [queued, setQueued] = useState(false)
  const [bottom, setBottom] = useState(72)
  // ¿Sonaba lo de antes? (al cerrar la vista previa se reanuda)
  const resumeRef = useRef(false)

  // Abrir: se pausa lo que sonaba (sin quitarlo) y se buscan las fuentes del audio
  useEffect(() => {
    if (!track) return
    const st = useMusicStore.getState()
    resumeRef.current = resumeRef.current || (st.isVisible && st.isPlaying)
    if (st.isPlaying) st.setIsPlaying(false)
    let alive = true
    setUrls([])
    setIdx(0)
    setT(0)
    setDur(0)
    setFailed(false)
    setLoading(true)
    setQueued(false)
    loadAudioCandidates(track.id)
      .then((c) => {
        if (!alive) return
        const list = orderCandidates(c, false).map((x) => x.url)
        if (!list.length) {
          setFailed(true)
          setLoading(false)
        }
        setUrls(list)
      })
      .catch(() => alive && (setFailed(true), setLoading(false)))
    return () => {
      alive = false
    }
  }, [track])

  // Si vuelve a sonar el reproductor principal (play en la barra), la vista previa se pausa
  useEffect(
    () =>
      useMusicStore.subscribe((s, prev) => {
        if (s.isPlaying && !prev.isPlaying && usePreviewStore.getState().track) {
          resumeRef.current = false
          audioRef.current?.pause()
        }
      }),
    []
  )

  // Se ubica justo encima del reproductor pequeño (o de la barra de abajo)
  useEffect(() => {
    if (!track) return
    const place = () => {
      const dock = document.querySelector('[data-player-dock]') as HTMLElement | null
      const r = dock?.getBoundingClientRect()
      const nav = window.innerWidth < 640 ? 56 : 0
      const top = r && r.height > 0 ? r.top : window.innerHeight - nav
      setBottom(Math.max(8, window.innerHeight - top + 8))
    }
    place()
    const iv = setInterval(place, 800)
    window.addEventListener('resize', place)
    return () => {
      clearInterval(iv)
      window.removeEventListener('resize', place)
    }
  }, [track])

  if (!track) return null
  const src = urls[idx]

  const finish = (resume: boolean) => {
    audioRef.current?.pause()
    close()
    if (resume && resumeRef.current) {
      const st = useMusicStore.getState()
      if (st.isVisible) st.setIsPlaying(true)
    }
    resumeRef.current = false
  }
  const toggle = () => {
    const a = audioRef.current
    if (!a || !src) return
    if (a.paused) {
      if (useMusicStore.getState().isPlaying) useMusicStore.getState().setIsPlaying(false)
      a.play().catch(() => {})
    } else a.pause()
  }
  // Pasar al reproductor: suena ahora (desde donde iba) y después sigue la lista que escuchabas
  const toPlayer = () => {
    const at = audioRef.current?.currentTime || 0
    const st = useMusicStore.getState()
    const song: MusicVideo = { ...track, startAt: at > 3 ? Math.floor(at) : undefined }
    audioRef.current?.pause()
    resumeRef.current = false
    if (st.isVisible && st.queue.length) {
      st.enqueue([song], true)
      const s2 = useMusicStore.getState()
      const i = s2.queue.findIndex((v, k) => k > s2.currentIndex && v.id === song.id)
      if (i >= 0) s2.playIndex(i)
      else s2.play([song], 0)
    } else st.play([song], 0)
    useMusicStore.getState().setIsPlaying(true)
    close()
  }
  const toQueue = () => {
    useMusicStore.getState().enqueue([track], true)
    setQueued(true)
  }
  const artist = track.channelTitle

  return (
    <div className="fixed left-0 right-0 z-[85] flex justify-center px-3 pointer-events-none" style={{ bottom }}>
      <div className="pointer-events-auto w-full max-w-md rounded-2xl bg-surface-2/[0.98] backdrop-blur-xl border border-violet-400/30 shadow-2xl shadow-black/50 overflow-hidden" role="region" aria-label="Vista previa">
        <div className="flex items-center gap-3 p-2.5">
          <span className="relative w-12 h-12 shrink-0 rounded-lg overflow-hidden bg-surface-1">
            {track.thumbnail && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={track.thumbnail} alt="" className="w-full h-full object-cover" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-violet-300">Vista previa</span>
            <span className="block text-white text-sm font-semibold truncate">{track.title.replace(/^[^-–]+[-–]\s*/, '') || track.title}</span>
            <span className="block text-slate-400 text-xs truncate">
              {failed ? 'No se pudo cargar esta canción' : `${artist} · ${fmt(t)}${dur ? ` / ${fmt(dur)}` : ''}`}
            </span>
          </span>
          <button
            onClick={toggle}
            disabled={!src}
            className="w-11 h-11 shrink-0 rounded-full bg-white text-black flex items-center justify-center disabled:opacity-50"
            aria-label={playing ? 'Pausar vista previa' : 'Escuchar vista previa'}
          >
            {loading && !failed ? <Loader2 className="w-5 h-5 animate-spin" /> : playing ? <Pause className="w-5 h-5" fill="currentColor" /> : <Play className="w-5 h-5 ml-0.5" fill="currentColor" />}
          </button>
          <button onClick={() => finish(true)} className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/10" aria-label="Cerrar vista previa y seguir con lo que escuchabas">
            <X className="w-5 h-5" />
          </button>
        </div>
        {/* Barra de tiempo (se puede tocar para adelantar) */}
        <button
          className="block w-full h-1.5 bg-white/10"
          aria-label="Adelantar"
          onClick={(e) => {
            const a = audioRef.current
            if (!a || !dur) return
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
            a.currentTime = ((e.clientX - r.left) / r.width) * dur
          }}
        >
          <span className="block h-full bg-violet-400" style={{ width: dur ? `${(t / dur) * 100}%` : 0 }} />
        </button>
        <div className="grid grid-cols-2 gap-2 p-2.5 pt-2">
          <button onClick={toPlayer} disabled={failed} className="h-9 rounded-full bg-violet-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50">
            <ArrowUpRight className="w-4 h-4" /> Al reproductor
          </button>
          <button onClick={toQueue} className={`h-9 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-1.5 ${queued ? 'bg-emerald-500/20 text-emerald-300' : 'bg-surface-1 text-slate-200 border border-white/10'}`}>
            {queued ? <Check className="w-4 h-4" /> : <ListPlus className="w-4 h-4" />} {queued ? 'Suena a continuación' : 'A la cola'}
          </button>
        </div>
        {src && (
          <audio
            key={src}
            ref={audioRef}
            src={src}
            autoPlay
            preload="auto"
            onPlay={() => {
              setPlaying(true)
              if (useMusicStore.getState().isPlaying) useMusicStore.getState().setIsPlaying(false)
            }}
            onPlaying={() => setLoading(false)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              setDur(e.currentTarget.duration)
              setLoading(false)
            }}
            onEnded={() => finish(true)}
            onError={() => {
              if (idx + 1 < urls.length) setIdx(idx + 1)
              else {
                setFailed(true)
                setLoading(false)
              }
            }}
          />
        )}
      </div>
    </div>
  )
}
