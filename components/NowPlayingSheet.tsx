'use client'
import { useTrackLiked } from '@/lib/track-liked'
import { appBrand } from '@/lib/app-flavor'


import { useShallow } from 'zustand/react/shallow'
import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import LiveArtwork from '@/components/LiveArtwork'
import InlineVideo from '@/components/InlineVideo'
import SyncedVideo from '@/components/SyncedVideo'
import FollowByName from '@/components/FollowByName'
import TrackMenu from '@/components/TrackMenu'
import LyricsSheet from '@/components/LyricsSheet'
import ArtistAboutCard from '@/components/ArtistAboutCard'
import SongDownloadButton from '@/components/SongDownloadButton'
import CommentsSheet from '@/components/CommentsSheet'
import RelatedSheet from '@/components/RelatedSheet'
import { usePlaylistStore } from '@/store/playlistStore'
import { useYtSocial, compactNum } from '@/lib/yt-social'
import { usePhoneLandscape } from '@/lib/use-phone-landscape'
import QualityChip from '@/components/QualityChip'
import SectionSheet from '@/components/SectionSheet'
import { useChapters, chapterAt, fmtTime } from '@/lib/chapters'
import SongAboutCard from '@/components/SongAboutCard'
import { useSwipeDown } from '@/lib/use-swipe-down'
import SheetHandle from '@/components/SheetHandle'
import { ytIdOf } from '@/lib/pip'
import { useEqStore } from '@/store/eqStore'
import { trackShareUrl } from '@/lib/share'
import {
  Cast,
  ChevronDown,
  ListMusic,
  Heart,
  Shuffle,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Repeat,
  Repeat1,
  Headphones,
  MonitorPlay,
  Share2,
  Radio,
  Loader2,
  Lock,
  LockOpen,
  MoreVertical,
  SlidersHorizontal,
  Check,
  ChevronRight,
  X,
  ThumbsUp,
  ThumbsDown,
  MessageSquareText,
  ListPlus,
  Quote,
  Search,
  RotateCcw,
  RotateCw,
} from 'lucide-react'
import { useRadioNow, radioShift, radioGoLive, saveRadioSong } from '@/lib/radio-now'
import { useMusicStore, parseTrackMeta, splitTitle } from '@/store/musicStore'
import { useLiveStore } from '@/store/liveStore'

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}


interface NowPlayingSheetProps {
  open: boolean
  onClose: () => void
  /** Cerrar el reproductor e ir a otra página (álbum, artista) */
  onNavigate: (href: string) => void
  onOpenQueue: () => void
  onSwitchMode: (toAudio: boolean) => void
  /** Abrir el video de la canción aparte (si tiene) */
  onWatchVideo?: () => void
  /** La canción se está viendo como video en el reproductor (no en la ventana aparte) */
  videoOn?: boolean
  /** App de Android: mandar lo que suena a la TV (Chromecast) */
  onCast?: () => void
  /** TV en la que suena ahora (null si no) */
  castDevice?: string | null
  onCastStop?: () => void
  /** Pasar de ese video a solo la canción (audio), desde el mismo segundo */
  onSongOnly?: () => void
  /** Video de la canción dentro del reproductor (en el lugar de la carátula) */
  inline?: { id: string; start: number; native?: boolean } | null
  /** El video «solo imagen» del teléfono no cargó */
  onInlineNativeFail?: () => void
  inlineTimeRef?: React.MutableRefObject<number>
  onInlinePlaying?: () => void
  onInlineEnded?: () => void
  onInlineUnavailable?: () => void
  onInlineExpand?: () => void
  onInlineState?: (playing: boolean) => void
  inlineControlRef?: React.MutableRefObject<((func: 'playVideo' | 'pauseVideo' | 'seekTo', at?: number) => void) | null>
  inlineSyncTo?: () => number
  onInlineFloat?: () => void
  isAudioLoading: boolean
  played: number
  duration: number
  onSeek: (fraction: number) => void
}

/** Pantalla completa "Reproduciendo ahora" (se abre al tocar la canción en el mini reproductor). */
export default function NowPlayingSheet({
  open,
  onClose,
  onNavigate,
  onOpenQueue,
  onSwitchMode,
  onWatchVideo,
  videoOn,
  onSongOnly,
  inline,
  inlineTimeRef,
  onInlinePlaying,
  onInlineEnded,
  onInlineUnavailable,
  onInlineNativeFail,
  onInlineExpand,
  onInlineState,
  inlineControlRef,
  inlineSyncTo,
  onInlineFloat,
  onCast,
  castDevice,
  onCastStop,
  isAudioLoading,
  played,
  duration,
  onSeek,
}: NowPlayingSheetProps) {
  const {
    queue,
    currentIndex,
    isPlaying,
    saved,
    audioMode,
    radioEnabled,
    repeatMode,
    shuffle,
    togglePlay,
    playNext,
    playPrev,
    toggleSaved,
    cycleRepeat,
    toggleShuffle,
  } = useMusicStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      isPlaying: s.isPlaying,
      saved: s.saved,
      audioMode: s.audioMode,
      radioEnabled: s.radioEnabled,
      repeatMode: s.repeatMode,
      shuffle: s.shuffle,
      togglePlay: s.togglePlay,
      playNext: s.playNext,
      playPrev: s.playPrev,
      toggleSaved: s.toggleSaved,
      cycleRepeat: s.cycleRepeat,
      toggleShuffle: s.toggleShuffle,
    }))
  )
  const video = queue[currentIndex]
  // (antes de cualquier return: es un hook)
  const trackLiked = useTrackLiked(video)
  // Capítulos del video (conciertos y videos largos): la lista de canciones con su minuto
  const chapters = useChapters(video && !video.streamUrl ? ytIdOf(video) : null, duration)
  const [chaptersOpen, setChaptersOpen] = useState(false)
  // Teléfono acostado: carátula o video a pantalla completa con los controles encima (YouTube Music)
  const L = usePhoneLandscape()
  // Acostado: los controles se esconden solos a los 3,5 s mientras suena (para ver la imagen) y
  // aparecen al tocar la pantalla; tocar de nuevo los esconde
  const [ctl, setCtl] = useState(true)
  const ctlTimer = useRef<ReturnType<typeof setTimeout>>()
  const pokeCtl = () => {
    setCtl(true)
    clearTimeout(ctlTimer.current)
    if (L && useMusicStore.getState().isPlaying) ctlTimer.current = setTimeout(() => setCtl(false), 3500)
  }
  const isPlayingNow = useMusicStore((s) => s.isPlaying)
  useEffect(() => {
    if (!L || !open) {
      clearTimeout(ctlTimer.current)
      setCtl(true)
      return
    }
    pokeCtl()
    return () => clearTimeout(ctlTimer.current)
  }, [L, open, isPlayingNow]) // eslint-disable-line react-hooks/exhaustive-deps
  const [locked, setLocked] = useState(false)
  const [lockHint, setLockHint] = useState(false)
  const lockHintTimer = useRef<ReturnType<typeof setTimeout>>()
  // (al enderezar el teléfono o cerrar el reproductor se desbloquea)
  useEffect(() => {
    if (!L || !open) setLocked(false)
  }, [L, open])
  const fade = L ? `transition-opacity duration-300 ${ctl && !locked ? 'opacity-100' : 'opacity-0 pointer-events-none'}` : ''
  const { favoriteRadios, toggleFavoriteRadio } = useLiveStore()
  const [dragValue, setDragValue] = useState<number | null>(null)
  // La barra no puede quedar "agarrada": se suelta al cambiar de canción, al cerrar y, por si el
  // teléfono no avisó que se soltó el dedo (deslizó como scroll), a los 2 s sin moverla
  const dragTimer = useRef<ReturnType<typeof setTimeout>>()
  const startDrag = (v: number) => {
    setDragValue(v)
    clearTimeout(dragTimer.current)
    dragTimer.current = setTimeout(() => setDragValue(null), 2000)
  }
  const endDrag = (v?: number) => {
    clearTimeout(dragTimer.current)
    setDragValue((cur) => {
      const target = v ?? cur
      if (target !== null && target !== undefined) onSeek(target)
      return null
    })
  }
  useEffect(() => {
    setDragValue(null)
  }, [video?.id, open])
  const rootRef = useRef<HTMLDivElement>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  // Lado de la portada: lo que quepa en el espacio libre (ancho y alto), para que nada se corte
  const coverBoxRef = useRef<HTMLDivElement>(null)
  const [coverSize, setCoverSize] = useState(0)
  useEffect(() => {
    const el = coverBoxRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setCoverSize(Math.floor(Math.min(el.clientWidth, el.clientHeight))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [open, !!inline, !!video]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cerrado: fuera del foco y de los lectores de pantalla
  useEffect(() => {
    if (rootRef.current) rootRef.current.inert = !open
  }, [open])

  // Bloquea el scroll de la página detrás
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  const [copied, setCopied] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [lyricsOpen, setLyricsOpen] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [relatedOpen, setRelatedOpen] = useState(false)
  // Me gusta y comentarios de YouTube (para los números de los botones, como en YouTube Music)
  const ytSocial = useYtSocial(open && video && !video.streamUrl ? ytIdOf(video) || undefined : undefined)
  const eqOn = useEqStore((s) => s.enabled && s.applies)
  useEffect(() => {
    if (!open) {
      setMenuOpen(false)
      setCommentsOpen(false)
      setRelatedOpen(false)
    }
  }, [open])

  // Radio: la canción que suena en la emisora (si la manda) y lo guardado para retroceder
  const radioNowAll = useRadioNow()
  const [radioMsg, setRadioMsg] = useState('')
  const [radioSaving, setRadioSaving] = useState(false)

  if (!video) return null

  const isLive = !!video.streamUrl
  const rn = isLive && radioNowAll.station === video.id ? radioNowAll : null
  const radioSong = rn?.song ? rn : null
  const isSaved = isLive ? favoriteRadios.some((t) => t.id === video.id) : trackLiked
  const artist = isLive ? (radioSong ? [radioSong.artist, video.title].filter(Boolean).join(' · ') : video.channelTitle) : parseTrackMeta(video).artist || video.channelTitle
  // "Artista - Canción" → título solo con la canción (las radios conservan su nombre, o muestran la canción que suena)
  const songTitle = isLive ? radioSong?.song || video.title : splitTitle(video.title).song || video.title
  const value = dragValue ?? played
  const elapsed = value * duration
  const isLast = currentIndex >= queue.length - 1
  const source = isLive ? 'Radio en vivo' : radioEnabled && isLast ? 'Radio' : `Tu cola · ${currentIndex + 1} de ${queue.length}`

  // Enlace a la propia app: quien lo abra la escucha aquí (YouTube, discos de archive.org y MP3)
  const handleShare = async () => {
    const url = await trackShareUrl(video)
    const text = `Escucha "${songTitle}"${artist ? ` de ${artist}` : ''} en ${appBrand()}`
    try {
      if (navigator.share) {
        await navigator.share({ title: video.title, text, url })
      } else {
        await navigator.clipboard.writeText(`${text}\n${url}`)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }
    } catch {}
  }

  // Activo: círculo de color (antes solo cambiaba un poco el color del ícono y no se notaba)
  const sideBtn = (active: boolean) =>
    `relative w-12 h-12 flex items-center justify-center transition-colors ${active ? 'text-violet-300' : 'text-white/90 hover:text-white'}`
  // Botones de la fila bajo el título (como en YouTube Music)
  const chip = 'shrink-0 h-10 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-semibold text-white whitespace-nowrap active:bg-white/20'

  return (
    <div
      ref={rootRef}
      className={`fixed inset-0 z-[90] bg-obsidian transition-transform duration-300 ease-out ${
        open ? 'translate-y-0' : 'translate-y-full pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Reproduciendo ahora"
      aria-hidden={!open}
    >
      {/* Luz ambiental tomada de la portada */}
      {video.thumbnail && (
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden>
          <Image src={video.thumbnail} alt="" fill sizes="100vw" className="object-cover scale-150 blur-3xl opacity-30" unoptimized={isLive} />
          <div className="absolute inset-0 bg-gradient-to-b from-obsidian/40 via-obsidian/70 to-obsidian" />
        </div>
      )}

      {/* Pantalla bloqueada (acostado): los toques no hacen nada; al tocar aparece el candado */}
      {L && locked && (
        <div
          className="absolute inset-0 z-[60]"
          onClick={() => {
            setLockHint(true)
            clearTimeout(lockHintTimer.current)
            lockHintTimer.current = setTimeout(() => setLockHint(false), 3000)
          }}
        >
          {lockHint && (
            <div className="absolute inset-x-0 top-6 flex flex-col items-center gap-2">
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  setLocked(false)
                  setLockHint(false)
                  pokeCtl()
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
      )}
      {/* Cerrar: flotante, siempre a la vista aunque se baje hasta los comentarios */}
      <div className={`absolute inset-x-0 top-0 z-20 pointer-events-none ${fade}`}>
        <div className={L ? 'px-6 pt-2' : 'max-w-md mx-auto px-5 pt-[max(env(safe-area-inset-top),12px)] py-2'}>
          <button
            onClick={onClose}
            className="pointer-events-auto w-11 h-11 -ml-2 flex items-center justify-center text-white"
            aria-label="Cerrar reproductor"
          >
            <ChevronDown className="w-7 h-7" />
          </button>
        </div>
      </div>
      <div className={`relative h-full ${L ? 'overflow-hidden' : 'overflow-y-auto'}`}>
        {/* Todo el reproductor cabe en la pantalla (sin bajar): la portada se achica lo necesario.
            Sobre el artista y los comentarios van en una ventana aparte */}
        <div className={L ? 'relative h-full flex flex-col px-6 pt-2 pb-3' : 'max-w-md mx-auto h-full min-h-[560px] flex flex-col px-5 pt-[max(env(safe-area-inset-top),12px)] pb-[max(env(safe-area-inset-bottom),12px)]'}>
          {/* Acostado: oscurecido arriba y abajo para que se lean los controles sobre la imagen */}
          {L && <div className={`absolute inset-0 z-[1] pointer-events-none bg-gradient-to-b from-black/70 via-black/25 to-black/80 ${fade}`} aria-hidden />}
          {/* Acostado: tocar la imagen muestra u oculta los controles */}
          {L && (
            <button
              className="absolute inset-0 z-[5] cursor-default"
              aria-label={ctl ? 'Ocultar controles' : 'Mostrar controles'}
              onClick={() => (ctl ? (clearTimeout(ctlTimer.current), setCtl(false)) : pokeCtl())}
            />
          )}
          {/* Barra superior como en YouTube Music: cerrar (flota encima), canción o video, TV y más */}
          <div onPointerDown={() => L && pokeCtl()} className={`flex items-center justify-between gap-2 py-2 ${L ? `relative z-10 order-0 ${fade}` : ''}`}>
            <span className="w-11 h-11 shrink-0" aria-hidden />
            {onWatchVideo || videoOn ? (
              <div className="flex p-1 rounded-full bg-white/10" role="tablist" aria-label="Canción o video">
                <button
                  role="tab"
                  aria-selected={!(videoOn || inline)}
                  aria-label="Canción"
                  title="Canción"
                  onClick={() => onSongOnly?.()}
                  className={`w-16 h-9 rounded-full flex items-center justify-center ${!(videoOn || inline) ? 'bg-white/20 text-white' : 'text-white/70'}`}
                >
                  <Headphones className="w-5 h-5" />
                </button>
                <button
                  role="tab"
                  aria-selected={!!(videoOn || inline)}
                  aria-label="Video"
                  title="Video"
                  onClick={() => !(videoOn || inline) && onWatchVideo?.()}
                  className={`w-16 h-9 rounded-full flex items-center justify-center ${videoOn || inline ? 'bg-white/20 text-white' : 'text-white/70'}`}
                >
                  <MonitorPlay className="w-5 h-5" />
                </button>
              </div>
            ) : (
              <div className="text-center min-w-0 px-2">
                <p className="text-slate-500 text-[10px] font-bold uppercase tracking-[0.12em] font-display">Reproduciendo de</p>
                <p className="text-white text-sm font-bold font-display truncate flex items-center justify-center gap-1.5">
                  {radioEnabled && isLast && <Radio className="w-3.5 h-3.5 text-violet-300" />}
                  {source}
                </p>
              </div>
            )}
            <div className="flex items-center shrink-0 -mr-2">
              {/* Acostado: candado para que nada se presione sin querer */}
              {L && (
                <button
                  onClick={() => {
                    setLocked(true)
                    clearTimeout(ctlTimer.current)
                    setCtl(false)
                  }}
                  className="w-11 h-11 flex items-center justify-center text-white"
                  aria-label="Bloquear la pantalla (para no tocar nada sin querer)"
                >
                  <Lock className="w-6 h-6" />
                </button>
              )}
              {onCast ? (
                <button onClick={onCast} className={`w-11 h-11 flex items-center justify-center ${castDevice ? 'text-emerald-300' : 'text-white'}`} aria-label={castDevice ? `Sonando en ${castDevice}` : 'Escuchar en la TV'}>
                  <Cast className="w-6 h-6" />
                </button>
              ) : (
                <span className="w-11 h-11" aria-hidden />
              )}
              {!isLive ? (
                <button onClick={() => setMenuOpen(true)} className="w-11 h-11 flex items-center justify-center text-white" aria-label="Más opciones: álbum, artista y discografía">
                  <MoreVertical className="w-6 h-6" />
                </button>
              ) : (
                <span className="w-11 h-11" aria-hidden />
              )}
            </div>
          </div>

          {/* Portada: cuadrada y del tamaño que quepa (el resto del reproductor siempre a la vista) */}
          <div ref={coverBoxRef} className={L ? 'absolute inset-0 z-0' : 'mt-3 mb-3 flex-1 min-h-[96px] flex items-center justify-center'}>
            <div
              className={
                L
                  ? 'relative w-full h-full overflow-hidden bg-black'
                  : `relative mx-auto rounded-2xl overflow-hidden bg-surface-2 shadow-[0_20px_60px_rgb(var(--acc-500)_/_0.35)] border border-white/10 ${inline ? 'w-full h-full' : 'aspect-square'}`
              }
              style={inline || L ? undefined : { width: coverSize || '100%', height: coverSize || undefined }}
            >
              {inline && inlineTimeRef && (
                <div className="absolute inset-0 z-[2]">
                  {inline.native ? (
                    <SyncedVideo
                      key={`${inline.id}-${(inline as { key?: number }).key ?? 0}`}
                      videoId={inline.id}
                      fit={L ? 'contain' : 'cover'}
                      bare={L}
                      onFail={() => onInlineNativeFail?.()}
                      onFloat={onInlineFloat}
                    />
                  ) : (
                  <InlineVideo
                    key={`${inline.id}-${(inline as { key?: number }).key ?? 0}`}
                    videoId={inline.id}
                    startAt={inline.start}
                    timeRef={inlineTimeRef}
                    onPlaying={() => onInlinePlaying?.()}
                    onEnded={() => onInlineEnded?.()}
                    onExpand={() => onInlineExpand?.()}
                    onState={onInlineState}
                    controlRef={inlineControlRef}
                    syncTo={inlineSyncTo}
                    onFloat={onInlineFloat}
                    onUnavailable={onInlineUnavailable}
                  />
                  )}
                </div>
              )}
              {isLive && radioSong?.art ? (
                <>
                  {/* Carátula del disco que suena, con el logo de la emisora en una esquina */}
                  <Image src={radioSong.art} alt={radioSong.song} fill sizes="(max-width: 448px) 90vw, 400px" className="object-cover" unoptimized />
                  {video.thumbnail && (
                    <span className="absolute bottom-3 right-3 w-12 h-12 rounded-xl overflow-hidden bg-surface-2 ring-1 ring-white/20 shadow-lg">
                      <Image src={video.thumbnail} alt="" fill sizes="48px" className="object-contain p-1" unoptimized />
                    </span>
                  )}
                </>
              ) : isLive ? (
                <LiveArtwork src={video.thumbnail} alt={video.title} sizes="(max-width: 448px) 90vw, 400px" imageClassName="object-contain p-10" />
              ) : (
                video.thumbnail && (
                  <>
                    {/* Acostado: la carátula entera al centro, con ella misma difuminada de fondo */}
                    {L && <Image src={video.thumbnail} alt="" fill sizes="100vw" className="object-cover blur-2xl scale-110 opacity-60" aria-hidden />}
                    <Image src={video.thumbnail} alt={video.title} fill sizes={L ? '100vw' : '(max-width: 448px) 90vw, 400px'} className={L ? 'object-contain' : 'object-cover'} priority />
                  </>
                )
              )}
              {isLive ? (
                <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 whitespace-nowrap bg-black/60 backdrop-blur-md text-emerald-400 text-[10px] font-bold uppercase tracking-[0.08em] px-2.5 py-1 rounded-full font-display">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> En vivo
                </span>
              ) : audioMode && !inline && !L && (
                <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 whitespace-nowrap bg-black/60 backdrop-blur-md text-emerald-400 text-[10px] font-bold uppercase tracking-[0.08em] px-2.5 py-1 rounded-full font-display">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Modo audio
                </span>
              )}
            </div>
          </div>

          {/* Título (la flecha abre «Sobre la canción y el artista») */}
          <div className={`min-w-0 ${L ? `relative z-10 order-1 -mt-1 max-w-[60%] ${fade}` : ''}`}>
            {video.archiveRadio && (
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                {video.fromLibrary ? '♥ De tu biblioteca · ' : ''}Radio de Internet Archive
              </p>
            )}
            <button
              onClick={() => !isLive && artist && setInfoOpen(true)}
              className="max-w-full flex items-center gap-1.5 text-left"
              aria-label={isLive ? songTitle : `${songTitle}: sobre la canción y ${artist}`}
            >
              <h2 className={`min-w-0 text-white font-extrabold truncate ${L ? 'text-xl leading-7 drop-shadow' : 'text-[26px] leading-[32px]'}`}>{songTitle}</h2>
              {!isLive && artist && <ChevronRight className="w-6 h-6 text-slate-300 shrink-0" />}
            </button>
            <p className="text-slate-400 text-base truncate">{artist}</p>
          </div>

          {/* Fila de botones como en YouTube Music (se desliza hacia el lado) */}
          <div onPointerDown={() => L && pokeCtl()} className={`flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${L ? `relative z-10 order-5 mt-2 -mx-6 px-6 ${fade}` : 'mt-3 -mx-5 px-5'}`}>
            {isLive ? (
              <>
                {radioSong && (
                  <>
                    <button
                      onClick={async () => {
                        if (radioSaving) return
                        setRadioSaving(true)
                        const v = await saveRadioSong(radioSong)
                        setRadioSaving(false)
                        setRadioMsg(v ? `Guardada en Me gusta: ${v.title}` : 'No se encontró la canción')
                        setTimeout(() => setRadioMsg(''), 3500)
                      }}
                      className={chip}
                      aria-label={`Guardar en Me gusta: ${songTitle}`}
                    >
                      {radioSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <ThumbsUp className="w-5 h-5" />} Guardar canción
                    </button>
                    <button
                      onClick={() => onNavigate(`/music?q=${encodeURIComponent(`${radioSong.artist} ${radioSong.song}`.trim())}`)}
                      className={chip}
                      aria-label={`Buscar en la app: ${songTitle}`}
                    >
                      <Search className="w-5 h-5" /> Buscar canción
                    </button>
                  </>
                )}
                <button onClick={() => toggleFavoriteRadio(video)} className={chip} aria-pressed={isSaved}>
                  <Heart className={`w-5 h-5 ${isSaved ? 'fill-violet-300 text-violet-300' : ''}`} /> {isSaved ? 'Radio favorita' : 'Radio a favoritas'}
                </button>
              </>
            ) : (
              <>
                <div className="shrink-0 h-10 inline-flex items-center rounded-full bg-white/10 text-white text-sm font-semibold">
                  <button
                    onClick={() => toggleSaved(video)}
                    className="h-10 pl-4 pr-3 inline-flex items-center gap-2"
                    aria-pressed={isSaved}
                    aria-label={isSaved ? 'Quitar de Me gusta' : 'Me gusta'}
                  >
                    <ThumbsUp className={`w-5 h-5 ${isSaved ? 'fill-white' : ''}`} />
                    {ytSocial?.likes ? compactNum(ytSocial.likes + (isSaved ? 1 : 0)) : isSaved ? 'Te gusta' : 'Me gusta'}
                  </button>
                  <span className="w-px h-5 bg-white/25" aria-hidden />
                  <button
                    onClick={() => {
                      if (isSaved) toggleSaved(video)
                      playNext()
                    }}
                    className="h-10 pl-3 pr-4 inline-flex items-center"
                    aria-label="No me gusta (pasa a la siguiente)"
                    title="No me gusta (pasa a la siguiente)"
                  >
                    <ThumbsDown className="w-5 h-5" />
                  </button>
                </div>
                {/* Calidad del video (solo con el video a la vista) */}
                {inline && <QualityChip className={chip} />}
                <button onClick={() => setLyricsOpen(true)} className={chip}>
                  <Quote className="w-5 h-5" /> Letra
                </button>
                <button onClick={() => setCommentsOpen(true)} className={chip} aria-label="Comentarios">
                  <MessageSquareText className="w-5 h-5" />
                  {ytSocial?.commentCount ? compactNum(ytSocial.commentCount) : 'Comentarios'}
                </button>
                <button onClick={() => usePlaylistStore.getState().openAdd([video])} className={chip}>
                  <ListPlus className="w-5 h-5" /> Guardar
                </button>
                <button onClick={handleShare} className={chip}>
                  {copied ? <Check className="w-5 h-5" /> : <Share2 className="w-5 h-5" />} {copied ? 'Copiado' : 'Compartir'}
                </button>
                <SongDownloadButton video={video} className="!shrink-0 !h-10 !py-0 !px-4 !rounded-full !bg-white/10 !border-transparent !text-white !font-sans whitespace-nowrap" />
              </>
            )}
            <button onClick={onOpenQueue} className={chip}>
              <ListMusic className="w-5 h-5" /> Cola{queue.length > 0 ? ` · ${queue.length > 999 ? '999+' : queue.length}` : ''}
            </button>
            {!isLive && (
              <button onClick={() => useEqStore.getState().setOpen(true)} className={`${chip} ${eqOn ? '!text-emerald-300' : ''}`}>
                <SlidersHorizontal className="w-5 h-5" /> Ecualizador
              </button>
            )}
          </div>

          {/* Canción del concierto que suena (capítulos del video): anterior, siguiente y la lista */}
          {!isLive && chapters.length > 0 && duration > 0 && (() => {
            const ci = chapterAt(chapters, elapsed)
            const cur = chapters[Math.max(0, ci)]
            const go = (i: number) => chapters[i] && onSeek(Math.min(0.999, chapters[i].start / duration))
            return (
              <div onPointerDown={() => L && pokeCtl()} className={`mt-3 flex items-center gap-1 rounded-2xl bg-white/[0.06] border border-white/8 pl-1 pr-1 ${L ? `relative z-10 order-3 ${fade}` : ''}`}>
                <button onClick={() => go(ci <= 0 ? 0 : elapsed - chapters[ci].start > 3 ? ci : ci - 1)} className="w-10 h-10 shrink-0 flex items-center justify-center text-white" aria-label="Canción anterior del video">
                  <SkipBack className="w-4 h-4 fill-white" />
                </button>
                <button onClick={() => setChaptersOpen(true)} className="min-w-0 flex-1 text-left py-1.5" aria-label="Ver las canciones del video">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-violet-300">
                    Canción {Math.max(1, ci + 1)} de {chapters.length} · ver todas
                  </span>
                  <span className="block text-white text-sm font-semibold truncate">{cur?.title}</span>
                </button>
                <button onClick={() => go(ci + 1)} disabled={ci >= chapters.length - 1} className="w-10 h-10 shrink-0 flex items-center justify-center text-white disabled:opacity-30" aria-label="Siguiente canción del video">
                  <SkipForward className="w-4 h-4 fill-white" />
                </button>
              </div>
            )
          })()}

          {/* Progreso (las radios en vivo no tienen duración) */}
          {isLive ? (
            <div className={`mt-3 min-h-[52px] flex flex-col justify-center ${L ? `relative z-10 order-4 ${fade}` : ''}`}>
              {rn?.shift && rn.maxBack > 5 ? (
                <>
                  {/* Lo guardado de la radio: la parte que ya pasó y dónde va (a la derecha, el vivo) */}
                  <div className="relative h-1 rounded-full bg-white/12">
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-500 via-violet-500 to-purple-500"
                      style={{ width: `${Math.max(2, 100 - (Math.min(rn.behind, rn.maxBack) / rn.maxBack) * 100)}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button onClick={() => radioShift(30)} className="h-9 px-3 rounded-full bg-white/10 text-white text-xs font-bold inline-flex items-center gap-1.5 active:bg-white/20" aria-label="Retroceder 30 segundos">
                      <RotateCcw className="w-4 h-4" /> 30 s
                    </button>
                    <button
                      onClick={() => radioShift(-30)}
                      disabled={rn.behind < 4}
                      className="h-9 px-3 rounded-full bg-white/10 text-white text-xs font-bold inline-flex items-center gap-1.5 active:bg-white/20 disabled:opacity-30"
                      aria-label="Adelantar 30 segundos"
                    >
                      30 s <RotateCw className="w-4 h-4" />
                    </button>
                    <span className="flex-1" />
                    {rn.behind > 3 ? (
                      <button onClick={radioGoLive} className="h-9 px-3 rounded-full bg-emerald-500/15 text-emerald-300 text-xs font-bold uppercase tracking-[0.06em] inline-flex items-center gap-1.5 active:bg-emerald-500/25">
                        <span className="font-mono normal-case text-amber-300">−{formatTime(rn.behind)}</span> · Ir al vivo
                      </button>
                    ) : (
                      <span className="flex items-center gap-1.5 text-emerald-400 text-xs font-bold uppercase tracking-[0.08em] font-display">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> En vivo
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="h-1 rounded-full bg-gradient-to-r from-emerald-500 via-violet-500 to-purple-500" />
                  <p className="flex items-center gap-1.5 text-emerald-400 text-xs font-bold uppercase tracking-[0.08em] font-display mt-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Transmisión en vivo
                  </p>
                </>
              )}
              {radioMsg && <p className="mt-2 text-xs text-violet-200 truncate">{radioMsg}</p>}
            </div>
          ) : (
          <div onPointerDown={() => L && pokeCtl()} className={L ? `relative z-10 order-4 ${fade}` : 'mt-4'}>
            <div className="relative h-6 flex items-center group">
              <div className="absolute inset-x-0 h-1 group-active:h-1.5 rounded-full bg-white/12 overflow-hidden transition-all">
                <div
                  className="h-full bg-gradient-to-r from-violet-500 to-purple-500"
                  style={{ width: `${value * 100}%` }}
                />
              </div>
              {/* Dónde empieza cada canción del video */}
              {duration > 0 &&
                chapters.slice(1).map((c) => (
                  <span key={c.start} className="absolute top-1/2 -translate-y-1/2 w-[3px] h-2.5 rounded-full bg-obsidian/90 pointer-events-none" style={{ left: `calc(${(c.start / duration) * 100}% - 1px)` }} aria-hidden />
                ))}
              <div
                className="absolute w-3.5 h-3.5 rounded-full bg-white shadow-[0_0_12px_rgb(var(--acc-500)_/_0.9)] pointer-events-none"
                style={{ left: `calc(${value * 100}% - 7px)` }}
              />
              <input
                type="range"
                min={0}
                max={1}
                step={0.001}
                value={value}
                onChange={(e) => startDrag(parseFloat(e.target.value))}
                onPointerUp={(e) => endDrag(parseFloat(e.currentTarget.value))}
                onTouchEnd={(e) => endDrag(parseFloat(e.currentTarget.value))}
                onLostPointerCapture={() => endDrag()}
                onPointerCancel={() => {
                  clearTimeout(dragTimer.current)
                  setDragValue(null)
                }}
                onBlur={() => endDrag()}
                onKeyUp={(e) => endDrag(parseFloat(e.currentTarget.value))}
                aria-label="Progreso"
                className="absolute inset-0 w-full opacity-0 cursor-pointer touch-none"
              />
            </div>
            <div className="flex justify-between text-xs text-slate-400 font-mono mt-1">
              <span>{formatTime(elapsed)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>
          )}

          {/* Controles */}
          <div onPointerDown={() => L && pokeCtl()} className={L ? `relative z-[6] order-2 flex-1 flex items-center justify-center gap-6 pointer-events-none ${locked ? '' : '[&>*]:pointer-events-auto'} transition-opacity duration-300 ${ctl && !locked ? 'opacity-100' : 'opacity-0'}` : 'flex items-center justify-between mt-2'}>
            <button onClick={toggleShuffle} className={sideBtn(shuffle)} aria-label="Mezclar" aria-pressed={shuffle}>
              <Shuffle className="w-6 h-6" />
              {shuffle && <span className="absolute bottom-1 w-1 h-1 rounded-full bg-current" />}
            </button>
            <button onClick={playPrev} className="w-14 h-14 flex items-center justify-center text-white" aria-label="Anterior">
              <SkipBack className="w-7 h-7 fill-white" />
            </button>
            <button
              onClick={togglePlay}
              className="w-20 h-20 rounded-full cpn-play cpn-play-main bg-violet-300 hover:bg-violet-200 text-violet-950 flex items-center justify-center shadow-[0_8px_32px_rgb(var(--acc-500)_/_0.55)] transition-colors"
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
            >
              {isAudioLoading && isPlaying ? (
                <Loader2 className="w-8 h-8 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-8 h-8 fill-violet-950" />
              ) : (
                <Play className="w-8 h-8 fill-violet-950 ml-1" />
              )}
            </button>
            <button
              onClick={playNext}
              disabled={isLast && repeatMode !== 'all' && !radioEnabled}
              className="w-14 h-14 flex items-center justify-center text-white disabled:opacity-30"
              aria-label="Siguiente"
            >
              <SkipForward className="w-7 h-7 fill-white" />
            </button>
            <button
              onClick={cycleRepeat}
              className={sideBtn(repeatMode !== 'off')}
              aria-label={repeatMode === 'one' ? 'Repetir una' : repeatMode === 'all' ? 'Repetir todo' : 'Repetir'}
            >
              {repeatMode === 'one' ? <Repeat1 className="w-6 h-6" /> : <Repeat className="w-6 h-6" />}
              {repeatMode !== 'off' && <span className="absolute bottom-1 w-1 h-1 rounded-full bg-current" />}
            </button>
          </div>

          {/* Modo audio / video: Música es solo audio (los videos están en la sección Videos) */}
          {false && !isLive && (
          <button
            onClick={() => onSwitchMode(!audioMode)}
            className="mt-6 w-full flex items-center gap-3 bg-surface-1/80 backdrop-blur-xl border border-white/8 rounded-2xl px-4 py-3 text-left"
          >
            <span
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                audioMode ? 'bg-emerald-500/15 text-emerald-400' : 'bg-violet-500/15 text-violet-300'
              }`}
            >
              {audioMode ? <Headphones className="w-5 h-5" /> : <MonitorPlay className="w-5 h-5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className={`block text-[11px] font-bold uppercase tracking-[0.06em] font-display ${
                  audioMode ? 'text-emerald-400' : 'text-violet-300'
                }`}
              >
                {audioMode ? 'Modo audio' : 'Modo video'}
              </span>
              <span className="block text-slate-300 text-sm truncate">
                {audioMode ? 'Sigue sonando en segundo plano · toca para ver video' : 'Toca para volver al modo audio'}
              </span>
            </span>
          </button>

          )}

          {/* En la TV: lo que suena va a la TV (la TV sigue la cola sola) */}
          {castDevice ? (
            <div className={`flex items-center gap-3 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 px-4 py-3 ${L ? 'hidden' : 'mt-6'}`}>
              <Cast className="w-5 h-5 text-emerald-300 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-emerald-200 text-sm font-semibold truncate">Sonando en {castDevice}</span>
                <span className="block text-slate-400 text-xs">Siguiente y anterior cambian la canción en la TV</span>
              </span>
              <button onClick={onCastStop} className="shrink-0 text-xs font-bold text-white bg-white/10 rounded-full px-3 py-1.5">
                Detener
              </button>
            </div>
          ) : null}

          {/* Abajo, como «Relacionado» en YouTube Music: más canciones del artista y parecidos */}
          {!isLive && artist && !L && (
            <button onClick={() => setRelatedOpen(true)} className="mt-3 shrink-0 w-full flex flex-col items-center gap-2 pt-1 pb-1" aria-label={`Más de ${artist} y artistas similares`}>
              <span className="w-10 h-1 rounded-full bg-white/30" aria-hidden />
              <span className="max-w-full truncate text-white text-[15px] font-semibold">{artist}</span>
            </button>
          )}
        </div>
      </div>
      {infoOpen && !isLive && (
        <ArtistInfoModal onClose={() => setInfoOpen(false)} title={artist}>
          {/* Acerca de esta canción: su historia, inspiración, letra o grabación */}
          <SongAboutCard
            title={songTitle}
            artist={artist}
            className="mb-4"
            onReadMore={() => {
              // A su propia página: se puede seguir leyendo aunque cambie la canción
              setInfoOpen(false)
              onNavigate(`/music/sobre?${new URLSearchParams({ title: songTitle, artist, ...(video.album ? { album: video.album } : {}) })}`)
            }}
          />
          {!isLive && artist && <FollowByName name={artist} onNavigate={(href: string) => (setInfoOpen(false), onNavigate(href))} />}
          {/* Sobre el artista (y el disco): Wikipedia y MusicBrainz, de cualquier canción */}
          <ArtistAboutCard
            artist={artist}
            album={video.album}
            className="mt-4"
            onNavigate={(href: string) => {
              setInfoOpen(false)
              onNavigate?.(href)
            }}
          />
        </ArtistInfoModal>
      )}
      {commentsOpen && !isLive && (
        <CommentsSheet
          item={ytIdOf(video) || video.id}
          ytId={ytIdOf(video) || undefined}
          title={songTitle}
          artist={artist}
          thumbnail={video.thumbnail}
          isPlaying={isPlaying}
          onTogglePlay={togglePlay}
          onCast={onCast}
          onClose={() => setCommentsOpen(false)}
        />
      )}
      {relatedOpen && !isLive && artist && (
        <RelatedSheet
          artist={artist}
          currentId={video.id}
          onClose={() => setRelatedOpen(false)}
          onNavigate={(href) => {
            setRelatedOpen(false)
            onNavigate(href)
          }}
          onAbout={() => {
            setRelatedOpen(false)
            setInfoOpen(true)
          }}
        />
      )}
      {chaptersOpen && chapters.length > 0 && (
        <SectionSheet title="Canciones del video" subtitle={`${chapters.length} canciones · toca una para ir ahí`} onClose={() => setChaptersOpen(false)}>
          <ol className="divide-y divide-white/5">
            {chapters.map((c, i) => {
              const on = i === chapterAt(chapters, elapsed)
              return (
                <li key={c.start}>
                  <button
                    onClick={() => {
                      if (duration > 0) onSeek(Math.min(0.999, c.start / duration))
                      setChaptersOpen(false)
                    }}
                    className="w-full flex items-center gap-3 py-2.5 text-left"
                  >
                    <span className={`w-6 text-right text-sm tabular-nums ${on ? 'text-violet-300 font-bold' : 'text-slate-500'}`}>{i + 1}</span>
                    <span className={`min-w-0 flex-1 truncate text-[15px] ${on ? 'text-violet-300 font-semibold' : 'text-white'}`}>{c.title}</span>
                    <span className="text-slate-400 text-xs tabular-nums">{fmtTime(c.start)}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </SectionSheet>
      )}
      {lyricsOpen && !isLive && <LyricsSheet artist={artist} title={songTitle} onClose={() => setLyricsOpen(false)} />}
      {menuOpen && !isLive && (
        <TrackMenu video={video} artist={artist} title={songTitle} onClose={() => setMenuOpen(false)} onNavigate={onNavigate} />
      )}
    </div>
  )
}

/** Ventana de abajo con lo del artista: comentarios, biografía y disco (se cierra deslizando) */
function ArtistInfoModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const swipe = useSwipeDown(onClose)
  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={`Sobre ${title}`}>
      <button className="absolute inset-0 bg-black/60" onClick={onClose} aria-label="Cerrar" />
      <div style={swipe.style} className="relative w-full max-w-md max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-surface-1 border border-white/10">
        <div {...swipe.dragProps} className="shrink-0 px-5 pt-3 pb-2">
          <SheetHandle className="-mb-1" />
          <div className="mt-2 flex items-center gap-3">
            <p className="flex-1 min-w-0 truncate text-white font-bold font-display">La canción y {title}</p>
            <button onClick={onClose} className="w-9 h-9 rounded-full bg-surface-2 flex items-center justify-center text-slate-300" aria-label="Cerrar">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(env(safe-area-inset-bottom),20px)]">{children}</div>
      </div>
    </div>
  )
}
