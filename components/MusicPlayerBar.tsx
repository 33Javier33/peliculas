'use client'
import { isIOS } from '@/lib/ios'
import { trackRecentContexts } from '@/lib/recent-contexts'
import { phoneVideoHeight, getVideoQuality } from '@/lib/video-quality'
import { useTrackLiked } from '@/lib/track-liked'
import SwipeRow from '@/components/SwipeRow'
import { askAccount, countPlay, gateBlocks, isLimited, LIMITS } from '@/lib/account-gate'
import { appBrand } from '@/lib/app-flavor'

import { useShallow } from 'zustand/react/shallow'
import dynamic from 'next/dynamic'
import { useRef, useCallback, useEffect, useState, useMemo } from 'react'
import Image from 'next/image'
import LiveArtwork from '@/components/LiveArtwork'
import { usePathname, useRouter } from 'next/navigation'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  ListMusic,
  X,
  ChevronDown,
  Music,
  Plus,
  Heart,
  Sparkles,
  Maximize,
  Headphones,
  Loader2,
  Radio,
  Share2,
  ChevronsDownUp,
  TvMinimalPlay,
  Cast,
  MonitorSmartphone,
  Maximize2,
  Minimize2,
} from 'lucide-react'
import YoutubePlayer from '@/components/YoutubePlayer'
import { useMusicStore, parseTrackMeta, splitTitle } from '@/store/musicStore'
import { useLiveStore } from '@/store/liveStore'
import { startTiming } from '@/lib/start-timing'
import { nativePlayerOn, installNativeFacade, nativeRadioSrc, nativeRadioWarm, USER_PLAY_EVENT } from '@/lib/native-player'
import { useRadioNowPoller, useRadioNow, radioSongLabel } from '@/lib/radio-now'
import { startTaste, rankForRadio, favoriteArtists } from '@/lib/taste'
import { getSegments, usableSegments, skipTarget, getSkipOfftopic, type Segment } from '@/lib/skip-segments'
import type { AudioCandidate } from '@/lib/audio-sources'
import { loadAudioCandidates, loadWebCandidates, orderCandidates, audioSourcesDown, resetAudioDown, forgetAudio } from '@/lib/audio-candidates'
import type { MusicVideo } from '@/lib/youtube-music'
import { isLocalTrack, getLocalBlob } from '@/lib/local-music'
import { bestTrack } from '@/lib/track-match'
import { nativeAudioUrl, reportMediaState, isNativeApp, nativePrefetch, nativePrefetchVideo, nativePrefetchLater, nativePrefetchFile, nativeFileUrl, hasNativeEq, applyNativeEq, getNative, nativeListPrefetch } from '@/lib/native'
import NowPlayingSheet from '@/components/NowPlayingSheet'
import { trackShareUrl } from '@/lib/share'
import { useOfflineStore } from '@/store/offlineStore'
import { getFile } from '@/lib/offline-files'
import { phoneAudioUrl } from '@/lib/phone-storage'
import { useEqStore } from '@/store/eqStore'
import { useAutoEq } from '@/lib/auto-eq'
import { fetchRadioTracks } from '@/lib/archive-radio-client'
import { useSwipeDown } from '@/lib/use-swipe-down'
import { isArchiveFile } from '@/lib/audio-quality'
import { useAlwaysVideo, getAlwaysVideo, setAlwaysVideo } from '@/lib/always-video'
import SheetHandle from '@/components/SheetHandle'
import { songArtist, mainArtistName, genreOfArtist, classifyArtists } from '@/lib/library-radio'
import { precacheUpcoming, precachedUrl, precacheEnabled } from '@/lib/audio-precache'
import { useDevicesStore } from '@/lib/devices'
import { reportError } from '@/lib/usage'
import { attachEqualizer, updateEqualizer, resumeEqualizer, resetEqualizer, equalizerStalled, eqSafeUrl } from '@/lib/equalizer'
// react-player v3 — ref is HTMLVideoElement, props use native HTML video API
// eslint-disable-next-line @typescript-eslint/no-explicit-any
import { appHidden, PIP_EVENT, ytIdOf } from '@/lib/pip'
import { cachedYtAudio, cacheYtAudio, isDesktop } from '@/lib/yt-audio-cache'
import { tvSyncPos, nativeCast, nativeCastAvailable, nativeCastStop, nativeCastControl, castKind, openMirroring, canOpenMirroring, tvSync, castPosition } from '@/lib/native-cast'
import { useCastStore } from '@/components/CastButton'
import InlineVideo from '@/components/InlineVideo'
import SyncedVideo, { syncedVideoUrl } from '@/components/SyncedVideo'
import { SHOW_VIDEO_EVENT } from '@/lib/play-video-synced'
const ReactPlayer = dynamic(() => import('react-player'), { ssr: false }) as any

/** ¿Se puede escuchar sin internet? (descargada, guardada en el teléfono o música local) */
function playableOffline(t: MusicVideo): boolean {
  if (t.streamUrl || t.pending) return false
  if (isLocalTrack(t.id)) return true
  const items = useOfflineStore.getState().items
  if (t.audioUrl && items[t.audioUrl]) return true
  const yt = ytIdOf(t)
  return !!yt && !!items[`/api/stream?id=${yt}`]
}

/** Canción convertida de YouTube (/api/stream?id=…): su id de YouTube */
function convertedYtId(url: string): string | null {
  return url.match(/^\/api\/stream\?id=([A-Za-z0-9_-]{11})/)?.[1] ?? null
}

// La sección Música es solo audio (los videos van en la sección Videos)
const MUSIC_AUDIO_ONLY = true
// Tiempo tras pasar a segundo plano en el que una pausa se considera automática (de YouTube)
const AUTO_RESUME_WINDOW_MS = 5000
// Sin avance del audio durante este tiempo: la fuente se considera caída
const STALL_MS = 15000
// Sin empezar a sonar en este tiempo: se prueba la siguiente fuente
const START_MS = 7000
// Radio: más margen antes de reconectar (con señal débil el audio puede tardar en volver solo)
const LIVE_STALL_MS = 25000
// Temas de la cola que se preparan de antemano (ver «Precarga de toda la lista»)
const LIST_PREFETCH = 15
// Canciones del catálogo (artista, disco) cuyo video se busca antes de su turno
const PENDING_AHEAD = 8
// Archivos (archive.org, MP3, música del teléfono): una sola fuente, con datos lentos tarda más
const FILE_START_MS = 40000
const FILE_STALL_MS = 45000
const RESUME_KEY = 'cpn-resume-playing'

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0 || seconds === 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

/** Las próximas canciones de la lista (el teléfono las toca solo si la página está dormida) */
function upcomingForPhone() {
  const st = useMusicStore.getState()
  const out: { id: string; yt?: string; title: string; artist: string; artwork?: string; duration?: number }[] = []
  for (let i = st.currentIndex + 1; i < st.queue.length && out.length < 15; i++) {
    const v = st.queue[i]
    // (el video de YouTube de la canción, también si lo guarda aparte, como las de álbumes: antes
    // esas se saltaban y el teléfono se quedaba sin «siguiente» con la app dormida)
    const id = v.streamUrl ? null : ytIdOf(v)
    if (!id) continue
    out.push({
      // (las APK anteriores solo entienden el id de YouTube)
      id: /^(yta-)?[A-Za-z0-9_-]{11}$/.test(v.id) ? v.id : id,
      yt: id,
      title: v.title.replace(/^[^-–]+[-–]\s*/, '') || v.title,
      artist: v.channelTitle || '',
      artwork: v.thumbnail?.startsWith('http') ? v.thumbnail : undefined,
      duration: clockSeconds((v as { duration?: string }).duration),
    })
  }
  return out
}

const clockSeconds = (d?: string) => {
  if (!d) return undefined
  const p = d.split(':').map(Number)
  if (p.some((n) => !isFinite(n))) return undefined
  return p.reduce((a, n) => a * 60 + n, 0)
}

export default function MusicPlayerBar() {
  const playerRef = useRef<HTMLVideoElement>(null)
  // Reproductor del teléfono para toda la música (opción beta): el <audio> pasa a ser su control remoto
  const facadeOffRef = useRef<(() => void) | null>(null)
  const audioRefCb = useCallback((node: HTMLAudioElement | null) => {
    ;(playerRef as React.MutableRefObject<HTMLVideoElement | null>).current = node as unknown as HTMLVideoElement | null
    if (node && nativePlayerOn()) {
      facadeOffRef.current?.()
      facadeOffRef.current = installNativeFacade(node)
    }
  }, [])
  const [isSeeking, setIsSeeking] = useState(false)
  const isSeekingRef = useRef(false)
  isSeekingRef.current = isSeeking
  const [localPlayed, setLocalPlayed] = useState(0)
  const [localDuration, setLocalDuration] = useState(0)
  const [showVolumeSlider, setShowVolumeSlider] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [barHeight, setBarHeight] = useState(0)
  const barRef = useRef<HTMLDivElement>(null)
  const videoWrapRef = useRef<HTMLDivElement>(null)

  const {
    queue,
    currentIndex,
    isPlaying,
    volume,
    isMuted,
    played,
    isVisible,
    isQueueOpen,
    saved,
    audioBoost,
    hasHydrated,
    playNext,
    playPrev,
    togglePlay,
    setIsPlaying,
    setVolume,
    toggleMute,
    setPlayed,
    setDuration,
    registerSeek,
    toggleQueue,
    dismiss,
    playIndex,
    removeFromQueue,
    toggleSaved,
    setAudioBoost,
    audioMode,
    setAudioMode,
    radioEnabled,
    setRadioEnabled,
    appendToQueue,
    consumeResume,
  } = useMusicStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      isPlaying: s.isPlaying,
      volume: s.volume,
      isMuted: s.isMuted,
      played: s.played,
      isVisible: s.isVisible,
      isQueueOpen: s.isQueueOpen,
      saved: s.saved,
      audioBoost: s.audioBoost,
      hasHydrated: s.hasHydrated,
      playNext: s.playNext,
      playPrev: s.playPrev,
      togglePlay: s.togglePlay,
      setIsPlaying: s.setIsPlaying,
      setVolume: s.setVolume,
      toggleMute: s.toggleMute,
      setPlayed: s.setPlayed,
      setDuration: s.setDuration,
      registerSeek: s.registerSeek,
      toggleQueue: s.toggleQueue,
      dismiss: s.dismiss,
      playIndex: s.playIndex,
      removeFromQueue: s.removeFromQueue,
      toggleSaved: s.toggleSaved,
      setAudioBoost: s.setAudioBoost,
      audioMode: s.audioMode,
      setAudioMode: s.setAudioMode,
      radioEnabled: s.radioEnabled,
      setRadioEnabled: s.setRadioEnabled,
      appendToQueue: s.appendToQueue,
      consumeResume: s.consumeResume,
    }))
  )

  // Canción de YouTube cuyo audio ya se descargó (convertido): suena desde esa copia, como audio
  // (sigue con la pantalla apagada y sin internet) en vez del video de YouTube
  const queuedVideo = queue[currentIndex]
  const convertedKey =
    queuedVideo && !queuedVideo.audioUrl && !queuedVideo.streamUrl && /^[A-Za-z0-9_-]{11}$/.test(queuedVideo.id) ? `/api/stream?id=${queuedVideo.id}` : ''
  const convertedNow = useOfflineStore((s) => !!(convertedKey && s.items[convertedKey]))
  // Se decide al empezar la canción (si termina de descargarse mientras suena, no se cambia la
  // fuente: empezaría de nuevo)
  const convStartRef = useRef<{ id: string; conv: boolean }>({ id: '', conv: false })
  const soundingNow = useMusicStore((s) => s.soundingId)
  if (queuedVideo && convStartRef.current.id !== queuedVideo.id) convStartRef.current = { id: queuedVideo.id, conv: convertedNow }
  // Las descargas se cargan un instante después que la cola (al abrir la app): si aparece la copia
  // antes de que la canción empiece a sonar, se usa (antes quedaba marcada sin copia y, sin
  // internet, no sonaba aunque estuviera descargada)
  else if (queuedVideo && convertedNow && !convStartRef.current.conv && soundingNow !== queuedVideo.id) convStartRef.current = { id: queuedVideo.id, conv: true }
  const hasConverted = convertedNow && convStartRef.current.conv
  const currentVideo = useMemo(
    () => (queuedVideo && hasConverted ? { ...queuedVideo, audioUrl: convertedKey } : queuedVideo),
    [queuedVideo, hasConverted, convertedKey]
  )

  // ===== Radio: al empezar la última canción de la cola, se añade música parecida =====
  const [isRadioLoading, setIsRadioLoading] = useState(false)
  const [radioRetry, setRadioRetry] = useState(0)
  const isRadioLoadingRef = useRef(false)
  isRadioLoadingRef.current = isRadioLoading
  const radioSeedRef = useRef<string | null>(null)
  // La canción terminó mientras la radio aún buscaba: seguir en cuanto lleguen canciones
  const waitingForRadioRef = useRef(false)
  // La radio se prepara cuando queda una canción por delante (al terminar la última ya está lista,
  // sin quedar en silencio esperando)
  const isNearEnd = queue.length > 0 && currentIndex >= queue.length - 2

  useEffect(() => {
    if (!radioEnabled || !isNearEnd || !currentVideo || currentVideo.streamUrl || radioSeedRef.current === currentVideo.id) return
    // La radio de archive.org por género ya se rellena sola (más abajo)
    if (currentVideo.archiveRadio) return
    // Con "repetir todo" la cola vuelve a empezar: la radio no añade canciones
    if (useMusicStore.getState().repeatMode === 'all') return
    radioSeedRef.current = currentVideo.id
    const { history } = useMusicStore.getState()

    // Semilla: artista de la canción actual + tu artista más escuchado
    const artists: string[] = []
    const currentArtist = parseTrackMeta(currentVideo).artist || currentVideo.channelTitle
    if (currentArtist) artists.push(currentArtist)
    // + uno de los artistas que más te gustan (♥ y escuchados enteros), para que la radio vaya
    // hacia tu gusto; si aún no hay, el más escuchado
    const fav = favoriteArtists(3, artists)
    const pick = fav.length ? fav[Math.floor(Math.random() * fav.length)] : null
    if (pick) artists.push(pick)
    else
      for (const h of history) {
        const a = h.artist || h.channelTitle
        if (a && !artists.includes(a)) {
          artists.push(a)
          break
        }
      }
    const ids = Array.from(
      new Set([currentVideo.id, ...queue.slice(-10).map((v) => v.id), ...history.slice(0, 14).map((h) => h.id)])
    ).slice(0, 25)

    const params = new URLSearchParams({ ids: ids.join(','), genres: '1' })
    artists.forEach((a) => params.append('artist', a))
    setIsRadioLoading(true)

    // Primero, más canciones del MISMO artista o grupo (lo que se espera de una app de música);
    // solo si no hay, canciones parecidas de otros artistas
    const songKey = (t: MusicVideo) => normSong(t.title.replace(/^[^-–]+[-–]\s*/, ''))
    const inQueue = new Set(useMusicStore.getState().queue.map(songKey))
    const isFile = !!currentVideo.audioUrl
    const artistName = isFile ? songArtist(currentVideo) : mainArtistName(currentArtist || '')
    const artistParams = currentVideo.artistId ? `id=${currentVideo.artistId}` : artistName ? `name=${encodeURIComponent(artistName)}` : ''
    const fresh = (d: { tracks?: MusicVideo[] }) => (d.tracks ?? []).filter((t) => !inQueue.has(songKey(t)))
    // Al terminar el disco, la playlist o lo que sonaba: canciones de artistas parecidos (y unas
    // pocas del mismo). Si no se encuentran: discos de archive.org del mismo género (para archivos
    // y enlaces) o más del mismo artista / música parecida de YouTube.
    const similar: Promise<MusicVideo[]> = artistParams
      ? fetch(`/api/catalog/similar?${artistParams}`)
          .then((r) => (r.ok ? r.json() : { tracks: [] }))
          .then(fresh)
          .catch(() => [])
      : Promise.resolve([])

    similar
      .then(async (sim) => {
        if (sim.length >= 5) return { videos: sim.slice(0, 24) }
        if (isFile && artistName) {
          if (!genreOfArtist(artistName)) await classifyArtists([artistName], 1).catch(() => {})
          const genre = genreOfArtist(artistName)
          if (genre) {
            const tracks = await fetchRadioTracks(genre, useMusicStore.getState().queue).catch(() => [])
            if (tracks.length) return { videos: tracks, keep: true }
          }
        }
        const own = artistParams
          ? await fetch(`/api/catalog/artist-tracks?${artistParams}`)
              .then((r) => (r.ok ? r.json() : { tracks: [] }))
              .then(fresh)
              .catch(() => [])
          : []
        if (own.length >= 3) return { videos: own.slice(0, 20) }
        const r = await fetch(`/api/youtube/for-you?${params.toString()}`)
        return r.ok ? ((await r.json()) as { videos?: MusicVideo[] }) : null
      })
      .then((data: { videos?: MusicVideo[]; keep?: boolean } | null) => {
        const list = data?.videos ?? []
        // Radio de archive.org: se añade tal cual (sigue sola, sin fin)
        if (data?.keep) {
          const added = appendToQueue(list)
          if (added > 0 && waitingForRadioRef.current) useMusicStore.getState().playNext()
          return
        }
        // Preferimos lo que no has escuchado nunca; si queda poco, se completa con lo demás
        const heard = new Set(useMusicStore.getState().history.map((h) => h.id))
        // Según tu gusto: sin lo que saltas y con lo que te gusta más adelante
        const ranked = rankForRadio(list)
        const pool = ranked.length >= 3 ? ranked : list
        const fresh = pool.filter((v) => !heard.has(v.id))
        const added = appendToQueue((fresh.length >= 5 ? fresh : pool).slice(0, 20))
        if (added > 0 && waitingForRadioRef.current) useMusicStore.getState().playNext()
      })
      .catch(() => {
        radioSeedRef.current = null
      })
      .finally(() => {
        waitingForRadioRef.current = false
        setIsRadioLoading(false)
      })
  }, [radioEnabled, isNearEnd, currentVideo, queue, appendToQueue])

  // ===== Radio de Internet Archive por género: nunca se detiene =====
  // Cuando quedan pocas canciones se piden más del mismo género (otros discos, sin repetir)
  const archiveRadioGenre = currentVideo?.archiveRadio
  const archiveRadioLoadingRef = useRef(false)
  const archiveRadioFailsRef = useRef(0)
  useEffect(() => {
    if (!archiveRadioGenre || archiveRadioLoadingRef.current) return
    if (queue.length - 1 - currentIndex > 3) return
    archiveRadioLoadingRef.current = true
    setIsRadioLoading(true)
    useMusicStore.getState().trimPlayed(40)
    fetchRadioTracks(archiveRadioGenre, useMusicStore.getState().queue)
      .then((tracks) => {
        const added = appendToQueue(tracks)
        archiveRadioFailsRef.current = added > 0 ? 0 : archiveRadioFailsRef.current + 1
        if (added > 0 && waitingForRadioRef.current) useMusicStore.getState().playNext()
      })
      .catch(() => {
        archiveRadioFailsRef.current++
      })
      .finally(() => {
        waitingForRadioRef.current = false
        setIsRadioLoading(false)
        // Si archive.org no respondió, se reintenta en un rato (sin quedar en silencio para siempre)
        const wait = archiveRadioFailsRef.current ? Math.min(60000, 5000 * archiveRadioFailsRef.current) : 0
        setTimeout(() => {
          archiveRadioLoadingRef.current = false
          if (wait) setRadioRetry((n) => n + 1)
        }, wait)
      })
  }, [archiveRadioGenre, currentIndex, queue.length, appendToQueue, radioRetry])

  // ===== Modo audio (segundo plano real) =====
  const [audioSrc, setAudioSrc] = useState<{ id: string; candidates: AudioCandidate[]; index: number } | null>(null)
  const [audioFailedIds, setAudioFailedIds] = useState<Set<string>>(() => new Set())
  const audioFailedRef = useRef(audioFailedIds)
  audioFailedRef.current = audioFailedIds
  const pendingSeekRef = useRef(-1)
  // «Seguir en el mismo segundo» es de la canción en que se pidió: si cambia la canción se olvida
  // (antes quedaba guardado y la canción siguiente, p. ej. al tocar Tus me gusta tras ver un video,
  // empezaba a mitad: en la misma fracción en que iba la anterior)
  useEffect(() => {
    pendingSeekRef.current = -1
  }, [currentVideo?.id])
  const currentId = currentVideo?.id
  // Radio en vivo: siempre por <audio> con su stream directo
  const isLive = !!currentVideo?.streamUrl
  // ===== Canciones del catálogo "pendientes": se busca su video justo antes de sonar =====
  // (así un disco o un artista empieza a sonar al instante, sin esperar a buscar todo)
  const pendingTrack = currentVideo?.pending ? currentVideo : null
  useEffect(() => {
    if (!pendingTrack) return
    const pendingId = pendingTrack.id
    resolvePendingId(pendingTrack).then((id) => {
      const st = useMusicStore.getState()
      if (st.queue[st.currentIndex]?.id !== pendingId) return
      if (id) st.resolvePending(pendingId, id)
      else skipUnplayableRef.current(pendingId)
    })
  }, [pendingTrack])
  // Las siguientes pendientes se buscan ya (antes solo dos): el teléfono solo puede pasar solo a las
  // que tienen su video, así que con un artista o un disco se quedaba sin «siguiente» a la tercera
  // canción (con la app en segundo plano, el auto, los audífonos o la notificación)
  useEffect(() => {
    if (!currentId) return
    let alive = true
    const ids = useMusicStore
      .getState()
      .queue.slice(useMusicStore.getState().currentIndex + 1, useMusicStore.getState().currentIndex + 1 + PENDING_AHEAD)
      .filter((t) => t.pending)
    // De a dos, en orden (la que sigue primero)
    const run = async (list: MusicVideo[]) => {
      for (const t of list) {
        if (!alive) return
        const id = await resolvePendingId(t)
        if (id) useMusicStore.getState().resolvePending(t.id, id)
      }
    }
    run(ids.filter((_, i) => i % 2 === 0))
    run(ids.filter((_, i) => i % 2 === 1))
    return () => {
      alive = false
    }
  }, [currentId])

  // Música guardada en el teléfono: siempre por <audio> (suena sin conexión y bloqueado)
  const isLocalFile = isLocalTrack(currentId)
  // Archivo de audio desde un enlace (MP3, M4A…): también por <audio>, suena bloqueado
  // Fuentes de un archivo, en orden: directo, por la app de Android (respaldo) y por el
  // servidor de la app (si el sitio lo bloquea o tarda)
  // Descargada para escuchar sin conexión: se usa la copia del teléfono (primera fuente)
  const offlineKey = currentVideo?.audioUrl
  // Canción que ya está sonando desde internet: si se descarga mientras suena, sigue con la misma
  // fuente hasta terminar (cambiar a la copia descargada la hacía empezar de nuevo). La copia se
  // usa la próxima vez que suene.
  const streamingIdRef = useRef<string | null>(null)
  const keepStreaming = !!currentId && streamingIdRef.current === currentId
  const isDownloaded = useOfflineStore((s) => !!(offlineKey && s.items[offlineKey])) && !keepStreaming
  const [offlineUrl, setOfflineUrl] = useState<{ key: string; url: string } | null>(null)
  useEffect(() => {
    if (!isDownloaded || !offlineKey) return
    // Guardada como música del teléfono (Música/PulsoMedia): suena desde ese archivo
    const phoneId = useOfflineStore.getState().items[offlineKey]?.phoneId
    if (phoneId) {
      setOfflineUrl({ key: offlineKey, url: phoneAudioUrl(phoneId) })
      return
    }
    let url = ''
    let cancelled = false
    getFile(offlineKey)
      .then((blob) => {
        if (cancelled) return
        if (!blob) return useOfflineStore.getState().removeKeys([offlineKey])
        url = URL.createObjectURL(blob)
        setOfflineUrl({ key: offlineKey, url })
      })
      .catch(() => {})
    return () => {
      cancelled = true
      // Se libera un poco después (por si el reproductor aún lo está cerrando)
      if (url) setTimeout(() => URL.revokeObjectURL(url), 5000)
    }
  }, [isDownloaded, offlineKey])
  const offlineReady = !!offlineKey && offlineUrl?.key === offlineKey
  // Mientras se abre la copia descargada no se empieza a bajar de internet
  const waitingOffline = isDownloaded && !offlineReady

  // Descargada antes de que le tocara sonar (lib/audio-precache): se elige al empezar la canción y
  // no se cambia mientras suena (cambiar de fuente la haría empezar de nuevo)
  const preRef = useRef<{ id: string; url: string | null }>({ id: '', url: null })
  if (currentId && preRef.current.id !== currentId) preRef.current = { id: currentId, url: precachedUrl(currentVideo?.audioUrl) }
  const preUrl = preRef.current.url
  const hqArchive = useMusicStore((s) => s.audioBoost)
  const remoteCandidates = useMemo(() => {
    const direct = currentVideo?.audioUrl
    if (!direct) return [] as string[]
    const list: string[] = []
    // App de Android con el reproductor del teléfono: un disco de archive.org suena desde el teléfono
    // de entrada (igual que las siguientes de la lista). Antes se probaba primero la dirección
    // directa en la pantalla: eso detenía el teléfono y, si archive.org tardaba, se esperaban hasta
    // 40 s antes de pasarle la canción al teléfono (casi un minuto en sonar al tocar un disco)
    const viaPhone = nativeFileUrl(direct)
    const phoneFirst = !!viaPhone && nativePlayerOn()
    if (offlineUrl && offlineUrl.key === direct) list.push(offlineUrl.url)
    else if (phoneFirst) list.push(viaPhone!)
    else if (preUrl) list.push(preUrl)
    // Convertida de YouTube (/api/stream?id=…): en la app de Android, desde el propio teléfono
    const ytConv = direct.match(/^\/api\/stream\?id=([A-Za-z0-9_-]{11})/)
    const ytLocal = ytConv ? nativeAudioUrl(ytConv[1]) : null
    if (ytLocal) list.push(ytLocal)
    // Alta calidad: el original de archive.org (FLAC / MP3 320) antes que la copia liviana
    // (en la app con el teléfono a cargo no: sonaría en la pantalla y detendría el teléfono)
    if (hqArchive && isArchiveFile(direct) && !phoneFirst) list.push(`/api/archive-best?stream=1&u=${encodeURIComponent(direct)}`)
    // Directo primero (comprobado en todos los navegadores, con ecualizador incluido); por el
    // teléfono queda de respaldo (en algunos Android ese camino no suena y saltaba las canciones)
    list.push(direct)
    if (viaPhone && !phoneFirst) list.push(viaPhone)
    if (/^https?:\/\//.test(direct)) list.push(`/api/link-audio?u=${encodeURIComponent(direct)}`)
    return list
  }, [currentVideo?.audioUrl, offlineUrl, preUrl, hqArchive])
  const [remoteAttempt, setRemoteAttempt] = useState<{ id: string; n: number } | null>(null)
  const remoteIndex = remoteAttempt && currentId && remoteAttempt.id === currentId ? remoteAttempt.n : 0
  const remoteFileUrl = remoteCandidates[remoteIndex] ?? currentVideo?.audioUrl
  const isLocal = isLocalFile || !!remoteFileUrl
  const [localUrl, setLocalUrl] = useState<{ id: string; url: string } | null>(null)
  useEffect(() => {
    if (!isLocalFile || !currentId) return
    let url = ''
    let cancelled = false
    getLocalBlob(currentId).then((blob) => {
      if (cancelled) return
      if (!blob) return skipUnplayableRef.current(currentId)
      url = URL.createObjectURL(blob)
      setLocalUrl({ id: currentId, url })
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [isLocalFile, currentId])
  // Mientras se busca el video de una canción pendiente se muestra "cargando" (como el modo audio)
  const isPending = !!currentVideo?.pending
  // Canciones de archivos (discos de Internet Archive, MP3 de enlaces): se busca su video en YouTube
  // (artista + canción + duración) para poder verlo en el reproductor. La canción sigue sonando del
  // archivo y la imagen del video va pegada a ella
  const [matchVid, setMatchVid] = useState<Record<string, string | null>>({})
  const matchVidRef = useRef(matchVid)
  matchVidRef.current = matchVid
  const videoIdOf = useCallback(
    (t: MusicVideo | null | undefined) => ytIdOf(t) ?? (t ? matchVidRef.current[t.id] ?? null : null),
    []
  )
  useEffect(() => {
    const v = currentVideo
    if (!v || !v.audioUrl || v.streamUrl || v.pending || isLocalFile || ytIdOf(v) || v.id in matchVidRef.current) return
    const id = v.id
    // Se espera un poco: así no se busca nada al pasar canciones rápido y ya se sabe la duración
    const t = window.setTimeout(() => {
      const st = useMusicStore.getState()
      if (st.queue[st.currentIndex]?.id !== id) return
      const artist = parseTrackMeta(v).artist || v.channelTitle || ''
      const title = (splitTitle(v.title).song || v.title).replace(/^\s*\d{1,3}\s*[-.)]\s+/, '')
      const d = Math.round(st.duration > 0 ? st.duration : 0)
      fetch(`/api/catalog/resolve?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}&d=${d}`)
        .then((r) => (r.ok ? r.json() : { id: null }))
        .then((r: { id?: string | null }) => setMatchVid((m) => ({ ...m, [id]: r.id && /^[A-Za-z0-9_-]{11}$/.test(r.id) ? r.id : null })))
        .catch(() => {})
    }, 2500)
    return () => window.clearTimeout(t)
  }, [currentId]) // eslint-disable-line react-hooks/exhaustive-deps
  const currentMatch = currentVideo ? matchVid[currentVideo.id] ?? null : null
  // Inicio rápido: si el audio para segundo plano tarda más de 2,5 s, la canción empieza con
  // YouTube y pasa al audio propio al bloquear la pantalla o salir de la app (si ya está listo).
  // Los videos (no canciones) se ven en la ventana chica; las canciones van en audio
  // «Ver siempre el video» (Configuración): las canciones de YouTube se ven como video; al bloquear
  // o salir de la app pasan al audio y al volver, otra vez al video (desde donde iba)
  const alwaysVideo = useAlwaysVideo()
  // («Canción» elegida en el reproductor —o el audio que toma el relevo al bloquear— se respeta
  // siempre, también en los videos que venían de la sección Videos)
  const asVideo =
    !!currentVideo &&
    !(currentVideo as { forceAudio?: boolean }).forceAudio &&
    // (App: un video suena siempre desde el teléfono, como las canciones; su imagen se ve con
    // «Video», pegada al sonido. Nunca el reproductor de YouTube, que detenía el teléfono)
    ((!!currentVideo.isVideo && !isNativeApp()) ||
      // (App: las canciones suenan SIEMPRE desde el teléfono; «Ver siempre el video» muestra la
      // imagen pegada a la canción, más abajo. Antes la canción pasaba a ser un video de la página:
      // el teléfono se quedaba sin control y seguía sonando la anterior al tocar «Siguiente»)
      (alwaysVideo &&
      !isNativeApp() &&
      /^[A-Za-z0-9_-]{11}$/.test(currentVideo.id) &&
      !currentVideo.audioUrl &&
      !currentVideo.streamUrl &&
      !currentVideo.pending))
  const wantAudio = !!currentId && !asVideo && !audioFailedIds.has(currentId) && !audioSourcesDown()
  // Viéndose como video: el teléfono deja listo su audio (al bloquear, el cambio es al instante)
  useEffect(() => {
    if (asVideo && currentId && /^[A-Za-z0-9_-]{11}$/.test(currentId)) nativePrefetch(currentId)
  }, [asVideo, currentId])
  const [quickStartId, setQuickStartId] = useState<string | null>(null)
  const [audioSwitchId, setAudioSwitchId] = useState<string | null>(null)
  // Video en pantalla que pasa a audio propio al salir de la app o bloquear (y vuelve al video al regresar)
  const [bgAudioId, setBgAudioId] = useState<string | null>(null)
  const bgActiveRef = useRef(false)
  // ¿Sonaba algo al salir de la app o bloquear? (aunque YouTube se haya pausado solo después)
  const hiddenWantRef = useRef(false)
  // Ventana de video: flotante sobre la barra; "oculta" = de vuelta en la miniatura de la barra
  const [videoHidden, setVideoHidden] = useState(false)
  // Video de la canción abierto aparte (reproductor de Videos)
  const [videoModal, setVideoModal] = useState<{ id: string; title: string; channelTitle: string; startTime: number } | null>(null)
  // ===== Video dentro del reproductor grande (en el lugar de la carátula) =====
  // place: dentro del reproductor grande o en ventana flotante sobre la app
  // native: el video es solo la imagen, pegada a la canción (que suena siempre): como YouTube Music
  const [inline, setInline] = useState<{ id: string; start: number; place?: 'sheet' | 'float'; key?: number; native?: boolean } | null>(null)
  const inlineRef = useRef(inline)
  inlineRef.current = inline
  const inlineTimeRef = useRef(0)
  // El video del reproductor está sonando: la canción espera en pausa (sin darla por caída) y el
  // play/pausa del reproductor manda al video
  const videoOwnsRef = useRef(false)
  const inlineCtlRef = useRef<((func: 'playVideo' | 'pauseVideo' | 'seekTo', at?: number) => void) | null>(null)
  // El video agrandado viene del reproductor: al cerrarlo vuelve ahí (al video); «Canción», a la canción
  const expandedFromInlineRef = useRef(false)
  // Segundo de la canción cuando se abrió el video (si el video no carga, no avanza y no hay otro)
  const inlineOpenedAtRef = useRef(0)
  const showInline = useCallback(() => {
    if (gateBlocks('ver el video de la canción en el reproductor')) return
    const st = useMusicStore.getState()
    const id = videoIdOf(st.queue[st.currentIndex])
    if (!id) return
    const el = playerRef.current as unknown as HTMLMediaElement | null
    const start = el && isFinite(el.currentTime) ? el.currentTime : 0
    inlineOpenedAtRef.current = start
    // App de Android: la imagen del video la da el teléfono y la canción sigue sonando tal cual
    // (sin traspaso de sonido: nunca hay corte). Si no carga, el video de YouTube de siempre
    const native = !!syncedVideoUrl(id) && useAudioRef.current
    // App: el video siempre es el de la app (pegado a la canción), nunca el de YouTube
    if (!native && isNativeApp()) {
      setTvNotice('El video de esta canción no está disponible')
      window.setTimeout(() => setTvNotice(null), 5000)
      return
    }
    setInline({ id, start, native })
  }, [])
  /** La imagen del teléfono no cargó: el video de YouTube (con el traspaso de sonido de antes) */
  const nativeVideoFailed = useCallback(() => {
    // (para el panel de administración: saber si la imagen del teléfono falla)
    reportError('video', 'La imagen del video del teléfono no cargó (ni en calidad liviana): siguió la canción')
    // El sonido NO pasa al video de YouTube (eso traía el lag, los cortes al bloquear y el sonido
    // saliendo del video): sigue la canción de la app con su carátula y se avisa
    setInline((cur) => (cur && cur.native ? null : cur))
    setTvNotice('No se pudo cargar el video (señal débil). Sigue la canción; prueba «Video» otra vez en un rato')
    window.setTimeout(() => setTvNotice(null), 7000)
  }, [])
  // El video «solo imagen» se pega al audio de la canción
  useEffect(() => {
    ;(window as unknown as { __cpnAudioEl?: () => HTMLMediaElement | null }).__cpnAudioEl = () => playerRef.current as unknown as HTMLMediaElement | null
    // Medición de la velocidad de arranque (Configuración)
    startTiming()
    // La radio aprende de lo que saltas y de lo que escuchas entero
    startTaste()
    // Lo último que escuchaste (discos, artistas, playlists, radios): para los accesos del inicio
    trackRecentContexts()
  }, [])
  /** Del video a la canción, desde el mismo segundo (sin salir del reproductor) */
  const backToSong = useCallback((t?: number) => {
    // Si el video nunca avanzó (no cargó), vuelve al segundo en que se abrió
    const at = typeof t === 'number' && t > 0 ? t : inlineTimeRef.current > 0 ? inlineTimeRef.current : inlineOpenedAtRef.current
    const wasPlaying = useMusicStore.getState().isPlaying
    // ¿El video llegó a tomar el sonido? Si no (video sin imagen o que no cargó), la canción siguió
    // sonando y ya está donde debe: no se mueve (antes volvía al segundo del video, casi siempre
    // el comienzo, y la canción empezaba de nuevo)
    const tookOver = videoOwnsRef.current
    videoOwnsRef.current = false
    const el = playerRef.current as unknown as HTMLMediaElement | null
    // La canción ya venía sonando en silencio a la par del video: se le sube el volumen y listo, sin
    // cortes (no se vuelve a buscar el segundo)
    if (tookOver && el && !el.paused && el.readyState >= 3 && Math.abs(el.currentTime - inlineTimeRef.current) <= 0.08) {
      el.playbackRate = 1
      el.muted = false
      setInline(null)
      if (!useMusicStore.getState().isPlaying) useMusicStore.getState().setIsPlaying(true)
      return
    }
    if (!tookOver) {
      setInline(null)
      if (el) el.muted = false
      if (el && wasPlaying && el.paused) el.play()?.catch?.(() => {})
      return
    }
    // (si la canción ya está en ese segundo —venía pareja en silencio— no se busca: buscar hace
    // que vuelva a cargar y eso era el corte)
    if (el && at > 0 && !(el.readyState >= 3 && Math.abs(el.currentTime - at) <= 0.3)) {
      const go = () => {
        if (isFinite(el.duration) && el.duration > 0) el.currentTime = Math.min(at + 0.1, el.duration - 1)
      }
      if (el.readyState >= 1) go()
      else el.addEventListener('loadedmetadata', go, { once: true })
    }
    if (!el || !wasPlaying || !inlineRef.current) {
      setInline(null)
      return
    }
    // App en segundo plano (bloqueo, otra app): la canción suena YA, con sonido. (Android pausa
    // solo cualquier audio en silencio con la app oculta: el empalme en silencio la dejaba muda)
    if (document.visibilityState === 'hidden') {
      el.muted = false
      setInline(null)
      el.play()?.catch?.(() => {})
      useMusicStore.getState().setIsPlaying(true)
      return
    }
    // Sin silencio ni eco: el video sigue sonando mientras la canción arranca en silencio; la
    // canción se pone pareja con el segundo exacto del video (acelerando o frenando un poco, sin
    // que se oiga) y recién ahí se cambia el sonido de uno a otro
    el.muted = true
    let done = false
    const t0 = Date.now()
    let timer: ReturnType<typeof setInterval> | null = null
    const finish = () => {
      if (done) return
      done = true
      if (timer) clearInterval(timer)
      el.playbackRate = 1
      el.muted = false
      setInline(null)
    }
    // Si el video no avanza (en pausa o detenido) no hay nada con qué empalmar: la canción entra ya
    let vLast = inlineTimeRef.current
    let vMovedAt = Date.now()
    timer = setInterval(() => {
      if (!inlineRef.current || Date.now() - t0 > 3000) return finish()
      if (inlineTimeRef.current !== vLast) {
        vLast = inlineTimeRef.current
        vMovedAt = Date.now()
      }
      if (el.paused || el.readyState < 3) return
      if (Date.now() - vMovedAt > 200) return finish()
      const d = el.currentTime - inlineTimeRef.current
      if (Math.abs(d) <= 0.05) return finish()
      if (Math.abs(d) > 1.5) {
        el.currentTime = inlineTimeRef.current + 0.25
        return
      }
      el.playbackRate = d < 0 ? (d < -0.4 ? 1.6 : 1.25) : d > 0.4 ? 0.6 : 0.8
    }, 40)
    el.play()?.catch?.(() => finish())
    useMusicStore.getState().setIsPlaying(true)
  }, [])

  // Con el video sonando, la barra y los segundos siguen al video (la canción está en pausa)
  useEffect(() => {
    if (!inline) return
    let lastSave = 0
    const id = setInterval(() => {
      if (!videoOwnsRef.current || isSeekingRef.current) return
      if (useMusicStore.getState().isPlaying) markSounding(inlineTimeRef.current)
      const el = playerRef.current as unknown as HTMLMediaElement | null
      // La canción en silencio se mantiene pareja con el video (acelerando o frenando un poco; si se
      // fue muy lejos, salta al segundo del video)
      if (el && !el.paused && el.readyState >= 2 && inlineTimeRef.current > 0 && useAudioRef.current) {
        if (document.visibilityState !== 'hidden') el.muted = true
        const dv = el.currentTime - inlineTimeRef.current
        const a = Math.abs(dv)
        if (a > 1.5) {
          try {
            el.currentTime = inlineTimeRef.current + 0.1
          } catch {}
          el.playbackRate = 1
        } else el.playbackRate = a <= 0.04 ? 1 : a > 0.3 ? (dv < 0 ? 1.25 : 0.8) : dv < 0 ? 1.06 : 0.94
      }
      const d = el && isFinite(el.duration) && el.duration > 0 ? el.duration : useMusicStore.getState().duration
      if (!d) return
      const f = Math.min(1, Math.max(0, inlineTimeRef.current / d))
      setLocalPlayed(f)
      if (Date.now() - lastSave > 1000) {
        lastSave = Date.now()
        useMusicStore.getState().setPlayed(f)
      }
    }, 100)
    return () => clearInterval(id)
  }, [inline])

  /**
   * Mover el video entre el reproductor y la ventana flotante sin que se note: la canción sigue
   * sonando desde el segundo del video mientras el video se vuelve a cargar en su nuevo lugar
   * (empieza en silencio, se pone parejo y retoma el sonido)
   */
  const moveInline = useCallback((place: 'sheet' | 'float') => {
    const cur = inlineRef.current
    if (!cur) return
    const at = inlineTimeRef.current
    const el = playerRef.current as unknown as HTMLMediaElement | null
    if (videoOwnsRef.current && el) {
      videoOwnsRef.current = false
      el.playbackRate = 1
      // (si la canción venía pareja en silencio, no se busca el segundo: sigue sin corte)
      const inSync = !el.paused && Math.abs(el.currentTime - at) < 1.2
      if (!inSync && at > 0 && isFinite(el.duration) && el.duration > 0) el.currentTime = Math.min(at, el.duration - 1)
      el.muted = false
      if (useMusicStore.getState().isPlaying) el.play()?.catch?.(() => {})
    }
    setInline({ id: cur.id, start: at, place, key: Date.now(), native: cur.native })
  }, [])

  // Ver el video desde donde va la canción (y al cerrarlo, la canción sigue desde donde quedó el video)
  const openVideo = useCallback(() => {
    const st = useMusicStore.getState()
    const v = st.queue[st.currentIndex]
    if (!v) return
    const el = playerRef.current as unknown as HTMLMediaElement | null
    const startTime = el && isFinite(el.currentTime) ? el.currentTime : 0
    const id = videoIdOf(v)
    if (!id) return
    // App de Android: el video en el reproductor grande, solo imagen pegada a la canción (sin cortes)
    if (syncedVideoUrl(id) && useAudioRef.current && !castingMusicRef.current) {
      window.dispatchEvent(new CustomEvent(SHOW_VIDEO_EVENT, { detail: id }))
      return
    }
    openedAtRef.current = startTime
    setVideoModal({ id, title: v.title, channelTitle: v.channelTitle, startTime })
  }, [])
  // La ventana de video sigue a la canción que suena: si tiene video, se muestra el suyo (desde
  // donde va el audio); si no, se cierra y sigue la canción
  const followVideo = useCallback((at?: number) => {
    const st = useMusicStore.getState()
    const v = st.queue[st.currentIndex]
    const id = videoIdOf(v)
    if (!v || !id) return setVideoModal(null)
    const el = playerRef.current as unknown as HTMLMediaElement | null
    const startTime = typeof at === 'number' ? at : el && isFinite(el.currentTime) ? el.currentTime + 0.8 : 0
    setVideoModal({ id, title: v.title, channelTitle: v.channelTitle, startTime })
  }, [])
  // Segundo de la canción cuando se abrió el video (si el video no carga, no hay otro segundo)
  const openedAtRef = useRef(0)
  const closeVideo = useCallback((t?: number) => {
    setVideoModal(null)
    const el = playerRef.current as unknown as HTMLMediaElement | null
    // La canción siguió sonando (el video no tenía imagen o no cargó): ya está donde debe
    if (el && !el.paused && !el.muted && el.currentTime > 0) {
      useMusicStore.getState().setIsPlaying(true)
      return
    }
    // Vuelve al segundo que tenía la canción; si el video nunca avanzó, al de cuando se abrió
    const at = typeof t === 'number' && t > 0 ? t : openedAtRef.current
    if (el && at > 0) {
      const go = () => {
        if (isFinite(el.duration) && el.duration > 0) el.currentTime = Math.min(at, el.duration - 1)
      }
      if (el.readyState >= 1) go()
      else el.addEventListener('loadedmetadata', go, { once: true })
    }
    useMusicStore.getState().setIsPlaying(true)
  }, [])
  const useAudio =
    isLive ||
    isLocal ||
    isPending ||
    bgAudioId === currentId ||
    (wantAudio && (quickStartId !== currentId || audioSwitchId === currentId))
  const useAudioRef = useRef(useAudio)
  useAudioRef.current = useAudio
  // Reproductor del teléfono: si la canción actual no va por el audio (video, fuente caída), el
  // teléfono no puede quedarse sonando la anterior (el «control remoto» de la página se desmonta y
  // antes la anterior seguía sonando: «Siguiente» no cambiaba nada hasta pausar y dar play)
  useEffect(() => {
    if (useAudio || !currentId || !nativePlayerOn()) return
    // Con la app fuera de la vista nunca se detiene el teléfono: es lo único que puede sonar
    if (document.visibilityState === 'hidden') return
    try {
      ;(getNative() as unknown as { npSrc?: (s: string, i: string, m: string | null) => void } | null)?.npSrc?.('', '', null)
    } catch {}
  }, [useAudio, currentId])
  // Radio: en la app suena en el reproductor del teléfono (con lo último guardado); en la web, directo
  const streamUrl = currentVideo?.streamUrl
  const liveSrc = useMemo(() => (streamUrl ? nativeRadioSrc(streamUrl) ?? streamUrl : undefined), [streamUrl])
  // Lo que suena en la emisora (título que manda la radio) y cuánto va atrás del vivo
  useRadioNowPoller(currentVideo, isPlaying)
  const radioNow = useRadioNow()
  const radioLabel = isLive && radioNow.station === currentVideo?.id ? radioSongLabel(radioNow) : ''
  const radioBehind = isLive && radioNow.shift && radioNow.station === currentVideo?.id ? radioNow.behind : 0
  const audioUrl = isLive
    ? liveSrc
    : isPending
      ? undefined
      : remoteFileUrl
      ? waitingOffline
        ? undefined
        : remoteFileUrl
      : isLocal
      ? localUrl?.id === currentId
        ? localUrl.url
        : undefined
      : useAudio && audioSrc?.id === currentId
      ? audioSrc.candidates[audioSrc.index]?.url
      : undefined
  const isAudioLoading = useAudio && !audioUrl
  // Canción que el reproductor tiene cargada de verdad. Al pasar a otra canción, mientras se busca
  // su audio, la anterior se descarga del reproductor: si no, algo podía volver a darle play y
  // sonaba una canción vieja con la pantalla mostrando la nueva
  const srcIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (audioUrl) {
      srcIdRef.current = currentId ?? null
      return
    }
    if (!useAudio || !srcIdRef.current || srcIdRef.current === currentId) return
    srcIdRef.current = null
    // Reproductor del teléfono: no se corta (puede que ya esté sonando la nueva, sin silencio)
    if (nativePlayerOn()) return
    const el = playerRef.current as unknown as HTMLMediaElement | null
    if (!el) return
    try {
      el.pause()
      el.removeAttribute('src')
      el.load()
    } catch {}
  }, [audioUrl, currentId, useAudio])
  // ¿Suena desde otra fuente que no sea la copia descargada (internet o la pre-descarga)? Se recuerda
  // para no cambiarle la fuente si se descarga mientras suena (empezaba de nuevo)
  if (currentId && audioUrl && audioUrl !== offlineUrl?.url) streamingIdRef.current = currentId
  else if (currentId && streamingIdRef.current && streamingIdRef.current !== currentId) streamingIdRef.current = null

  // ===== Ecualizador =====
  // Solo con fuentes que lo permiten (la app de Android, archivos, discos y MP3 de enlaces, o por
  // el servidor de la app). Radios y YouTube en la web quedan sin ecualizador: si no, el navegador
  // las dejaría en silencio. Al cambiar entre una y otra se usa un <audio> distinto (key).
  const eqEnabled = useEqStore((s) => s.enabled)
  // Automático: el preajuste cambia según el género de cada canción
  useAutoEq()
  const eqGains = useEqStore((s) => s.gains)
  const eqLeveler = useEqStore((s) => s.leveler)
  const eqPreset = useEqStore((s) => s.preset)
  const [eqNativeBlocked, setEqNativeBlocked] = useState(false)
  const isNativeSrc = !!audioUrl?.startsWith('http://127.0.0.1')
  // (Los MP3 de otros sitios, como archive.org, no: si no dan permiso CORS el audio fallaba y se
  // saltaban las canciones. Pasan por el ecualizador solo si vienen por el servidor de la app.)
  // (iPhone: Safari suspende el procesador de sonido de la web y el audio seguía «avanzando» en
  // silencio: ahí el ecualizador de la web no se usa)
  const eqSafe = useAudio && !isLive && !!audioUrl && !isIOS() && (isLocalFile || (isNativeSrc ? !eqNativeBlocked : eqSafeUrl(audioUrl)))
  // En "Normal" (todas las bandas en 0 y sin nivelador) no hay nada que procesar: el audio va
  // directo, sin pasar por el sistema de audio (cero riesgo de chasquidos)
  const eqDoesSomething = eqLeveler || eqGains.some((g) => Math.abs(g) > 0.05)
  // App de Android: el ecualizador lo hace el teléfono (Web Audio en Android chisporrotea), así que
  // la música nunca pasa por el sistema de audio de la web
  // (o la app misma, si en ese teléfono el del sistema no se nota: Configuración del ecualizador)
  const eqEngine = useEqStore((s) => s.engine)
  const [phoneEqAvailable] = useState(() => typeof window !== 'undefined' && hasNativeEq())
  const nativeEq = phoneEqAvailable && eqEngine === 'phone'
  // Al pasar al ecualizador de la app, el del teléfono se apaga
  useEffect(() => {
    if (phoneEqAvailable && eqEngine === 'app') applyNativeEq({ on: false, gains: [0, 0, 0, 0, 0], leveler: false, want: false })
  }, [phoneEqAvailable, eqEngine])
  const eqActive = !nativeEq && eqEnabled && eqSafe && eqDoesSomething
  // Al cambiar la salida de sonido (audífonos ↔ parlante Bluetooth) se arma un <audio> nuevo
  const [eqEpoch, setEqEpoch] = useState(0)
  useEffect(() => {
    if (!nativeEq) useEqStore.getState().setApplies(eqSafe)
  }, [eqSafe, nativeEq])
  // Ecualizador del teléfono: activo solo mientras suena la música de la app
  // (Al pausar se apaga recién a los 30 s y al mover las barras se aplica cuando se detienen: cada
  // encendido o cambio del procesador de audio se oía como un chasquido)
  // (want: lo elegido, aunque esté en pausa: el teléfono lo recuerda y lo prende solo antes de
  // sonar cuando se da play desde la notificación, los audífonos o el widget con la página dormida)
  const eqWasPlayingRef = useRef(isPlaying)
  useEffect(() => {
    if (!nativeEq) return
    const want = eqEnabled && eqDoesSomething
    const run = () => {
      const on = want && isPlaying
      const r = applyNativeEq({ on, gains: eqGains, leveler: eqLeveler, want })
      if (on || !eqEnabled) {
        useEqStore.getState().setNative(r)
        useEqStore.getState().setApplies(r === 'ok')
      }
    }
    // Al empezar a sonar: al instante (con espera, los primeros instantes sonaban sin ecualizador)
    const starting = isPlaying && !eqWasPlayingRef.current
    eqWasPlayingRef.current = isPlaying
    // (Un preajuste, también el automático al empezar cada canción, va al instante; la espera es
    // solo mientras se mueven las barras a mano)
    if (starting || (isPlaying && eqPreset !== 'custom')) {
      run()
      return
    }
    const t = setTimeout(run, want && !isPlaying ? 30000 : 180)
    return () => clearTimeout(t)
  }, [nativeEq, eqEnabled, eqDoesSomething, isPlaying, eqGains, eqLeveler, eqPreset])

  // Canción que no se puede reproducir: se salta para que la música siga fluida
  const [skipNotice, setSkipNotice] = useState<string | null>(null)
  const skipUnplayable = useCallback((id: string) => {
    const st = useMusicStore.getState()
    const cur = st.queue[st.currentIndex]
    if (!cur || cur.id !== id) return
    // Para el panel de administración: canciones que no se pudieron escuchar
    reportError(`audio ${id}`.slice(0, 60), `Canción que no se pudo reproducir (se saltó)${document.visibilityState === 'hidden' ? ' · app en segundo plano' : ''}`)
    pendingSeekRef.current = -1
    setSkipNotice(cur.title)
    if (st.currentIndex < st.queue.length - 1) st.playNext()
    else if (st.radioEnabled || cur.archiveRadio) waitingForRadioRef.current = true
  }, [])

  const skipUnplayableRef = useRef(skipUnplayable)
  skipUnplayableRef.current = skipUnplayable

  // ===== Sin conexión =====
  // Solo suena lo que está en el teléfono (descargado, guardado o música local). Si la canción que
  // toca no se puede escuchar sin internet, se salta a la siguiente que sí (antes intentaba cargarla
  // de internet, luego el video, y la música quedaba detenida).
  const [online, setOnline] = useState(true)
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null)
  useEffect(() => {
    const on = () => setOnline(navigator.onLine)
    on()
    window.addEventListener('online', on)
    window.addEventListener('offline', on)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', on)
    }
  }, [])
  const soundingForOffline = useMusicStore((s) => s.soundingId)
  useEffect(() => {
    if (online || !currentId || soundingForOffline === currentId) return
    const t = setTimeout(() => {
      if (navigator.onLine) return
      const st = useMusicStore.getState()
      const cur = st.queue[st.currentIndex]
      if (!cur || cur.id !== currentId || st.soundingId === cur.id || playableOffline(cur)) return
      const next = st.queue.findIndex((x, i) => i > st.currentIndex && playableOffline(x))
      if (next >= 0) {
        setOfflineNotice(`Sin conexión: suena lo descargado («${st.queue[next].title}»)`)
        st.playIndex(next)
      } else {
        setOfflineNotice('Sin conexión y no quedan canciones descargadas en la cola')
        st.setIsPlaying(false)
      }
    }, 1500)
    return () => clearTimeout(t)
  }, [online, currentId, soundingForOffline])
  useEffect(() => {
    if (!offlineNotice) return
    const t = setTimeout(() => setOfflineNotice(null), 5000)
    return () => clearTimeout(t)
  }, [offlineNotice])

  useEffect(() => {
    if (!skipNotice) return
    const t = setTimeout(() => setSkipNotice(null), 4000)
    return () => clearTimeout(t)
  }, [skipNotice])


  // YouTube no deja reproducir este video (bloqueado fuera de YouTube, eliminado, de otro país):
  // se busca otra subida de la misma canción antes de saltarla.
  const altTriedRef = useRef<Map<string, Set<string>>>(new Map())
  const tryAlternative = useCallback(
    async (failedId: string, maxTries = 4): Promise<boolean> => {
      const st = useMusicStore.getState()
      const index = st.currentIndex
      const track = st.queue[index]
      if (!track || track.id !== failedId || track.streamUrl) return false
      const tried = altTriedRef.current.get(track.title) ?? new Set<string>()
      tried.add(failedId)
      altTriedRef.current.set(track.title, tried)
      if (tried.size > maxTries) return false
      setSkipNotice(null)
      const altId = await findAlternativeId(track, tried)
      const now = useMusicStore.getState()
      if (!altId || now.currentIndex !== index || now.queue[index]?.id !== failedId) return false
      tried.add(altId)
      now.replaceTrackId(index, altId)
      return true
    },
    []
  )
  const tryAlternativeOrSkip = useCallback(
    async (failedId: string) => {
      if (!(await tryAlternative(failedId))) skipUnplayable(failedId)
    },
    [tryAlternative, skipUnplayable]
  )

  // Sin audio para segundo plano: primero se prueba otra subida de la misma canción (cuyo audio
  // sí se pueda obtener). Si no hay, con la app abierta suena con el reproductor de YouTube; con
  // la pantalla bloqueada (donde YouTube no suena) se pasa a la siguiente para no quedar en silencio.
  const markAudioFailed = useCallback(
    async (id: string) => {
      // Sin internet: a la siguiente que se pueda escuchar sin conexión (no al video, que no carga)
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const st = useMusicStore.getState()
        if (st.queue[st.currentIndex]?.id !== id) return
        const next = st.queue.findIndex((x, i) => i > st.currentIndex && playableOffline(x))
        if (next >= 0) st.playIndex(next)
        else st.setIsPlaying(false)
        return
      }
      const t = useMusicStore.getState().queue.find((x) => x.id === id)
      if (isLocalTrack(id) || t?.audioUrl) return skipUnplayable(id)
      // (Antes se buscaba otra subida de la canción: casi nunca ayudaba y demoraba cada canción)
      const st = useMusicStore.getState()
      if (st.queue[st.currentIndex]?.id !== id) return
      // App: nunca el reproductor de YouTube (sonaba mal y fallaba al bloquear o salir). Se busca
      // otra subida de la misma canción cuyo audio sí se pueda obtener; si no hay, la siguiente
      if (isNativeApp()) return void tryAlternativeOrSkip(id)
      if (document.visibilityState === 'hidden') skipUnplayable(id)
      else setAudioFailedIds((prev) => new Set(prev).add(id))
    },
    [tryAlternative, tryAlternativeOrSkip, skipUnplayable]
  )

  useEffect(() => {
    // En modo video también se prepara el audio (con unos segundos de margen): así al salir de
    // la app o bloquear el teléfono el video sigue sonando
    if (!currentId || isLive || isLocal || isPending || audioFailedIds.has(currentId)) return
    if (audioSrc?.id === currentId) return
    let cancelled = false
    // (En la app el audio del video se deja listo al instante: al salir o bloquear suena sin esperar)
    const delay = wantAudio || document.visibilityState === 'hidden' || isNativeApp() ? 0 : 1500
    const timer = setTimeout(() =>
    loadAudioCandidates(currentId).then((candidates) => {
      if (cancelled) return
      if (candidates.length === 0) {
        if (wantAudio) markAudioFailed(currentId)
        return
      }
      setAudioSrc({ id: currentId, candidates: orderCandidates(candidates, useMusicStore.getState().audioBoost), index: 0 })
      // Web, viéndose como video: su audio se guarda en el dispositivo; al minimizar o bloquear
      // sigue desde esa copia al instante (como en la app de Android)
      if (!wantAudio && !isNativeApp()) {
        const id = currentId
        cacheYtAudio(id).then((url) => {
          if (!url || cancelled) return
          setAudioSrc((prev) => (prev && prev.id === id && !useAudioRef.current && !prev.candidates.some((c) => c.url === url) ? { ...prev, candidates: [{ url, mimeType: 'audio/mp4', bitrate: 130000, source: 'app' }, ...prev.candidates], index: 0 } : prev))
        })
      }
    }), delay)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [wantAudio, currentId, audioSrc?.id, markAudioFailed, isLive, isLocal, isPending, audioFailedIds])

  const audioReady = audioSrc?.id === currentId
  useEffect(() => {
    // Música: sin inicio con video de YouTube (se espera el audio, que sigue sonando al bloquear)
    if (MUSIC_AUDIO_ONLY || !wantAudio || audioReady || !currentId || isLive || isLocal || isPending) return
    const id = currentId
    const t = setTimeout(() => {
      // Con la pantalla bloqueada YouTube no suena: ahí se sigue esperando el audio
      if (document.visibilityState === 'visible') setQuickStartId(id)
    }, 2500)
    return () => clearTimeout(t)
  }, [wantAudio, audioReady, currentId, isLive, isLocal, isPending])

  // Al salir de la app con la canción sonando por YouTube: se pasa al audio propio (sigue donde iba)
  const localPlayedRef = useRef(0)
  localPlayedRef.current = localPlayed
  useEffect(() => {
    // ¿Sonaba justo al salir de la app? (anotado al instante, antes de que YouTube se pause solo)
    let playingAtHide = false
    const switchIfNeeded = (e?: Event) => {
      const st = useMusicStore.getState()
      if (e?.type === 'visibilitychange') playingAtHide = document.visibilityState === 'hidden' && (st.isPlaying || playingAtHide)
      // Computador: el video sigue sonando solo al minimizar o cambiar de pestaña (no se corta)
      if (!isNativeApp() && isDesktop() && !bgActiveRef.current) return
      if (appHidden()) {
        // Sonaba al bloquear (YouTube ya pudo haberse pausado solo): se sigue con el audio propio
        if (!(st.isPlaying || hiddenWantRef.current || playingAtHide) || useAudioRef.current) return
        // Sonaba por el video porque su audio había fallado: al salir de la app el video se
        // detiene, así que se vuelve a pedir el audio desde cero (y sigue desde donde iba)
        if (currentId && (audioFailedRef.current.has(currentId) || audioSourcesDown())) {
          resetAudioDown(currentId)
          setAudioFailedIds((prev) => {
            const next = new Set(prev)
            next.delete(currentId)
            return next
          })
          setAudioSrc(null)
          pendingSeekRef.current = localPlayedRef.current
          bgActiveRef.current = true
          setBgAudioId(currentId)
          if (!st.isPlaying) st.setIsPlaying(true)
          return
        }
        // Siguiente pista con la pantalla bloqueada: también por audio propio
        if (bgActiveRef.current && currentId) return setBgAudioId(currentId)
        if (!audioReady) return
        pendingSeekRef.current = localPlayedRef.current
        if (!st.isPlaying) st.setIsPlaying(true)
        if (quickStartId && quickStartId === currentId) setAudioSwitchId(currentId)
        else {
          bgActiveRef.current = true
          setBgAudioId(currentId ?? null)
        }
      } else if (bgActiveRef.current) {
        // De vuelta en la app: otra vez el video, desde donde iba
        bgActiveRef.current = false
        if (bgAudioId === currentId) pendingSeekRef.current = localPlayedRef.current
        setBgAudioId(null)
      }
    }
    switchIfNeeded()
    document.addEventListener('visibilitychange', switchIfNeeded)
    // Ventana flotante con el video: no se pasa al audio (se sigue viendo el video ahí)
    window.addEventListener(PIP_EVENT, switchIfNeeded)
    return () => {
      document.removeEventListener('visibilitychange', switchIfNeeded)
      window.removeEventListener(PIP_EVENT, switchIfNeeded)
    }
  }, [quickStartId, currentId, audioReady, audioSwitchId, bgAudioId])

  // Radio, discos y enlaces: las próximas canciones se descargan completas antes de su turno
  useEffect(() => {
    const cur = queue[currentIndex]
    const offline = useOfflineStore.getState().items
    const upcoming = queue
      .slice(currentIndex + 1, currentIndex + 6)
      .filter((t) => t.audioUrl && !t.streamUrl && !offline[t.audioUrl] && !isLocalTrack(t.id))
      .map((t) => t.audioUrl as string)
    precacheUpcoming(cur?.audioUrl, upcoming)
  }, [queue, currentIndex])

  // Pre-carga la siguiente canción para que el cambio sea inmediato con la pantalla bloqueada
  const nextTrack = queue[currentIndex + 1]
  const nextId =
    nextTrack && !nextTrack.streamUrl && !nextTrack.pending && !nextTrack.audioUrl && !isLocalTrack(nextTrack.id) ? nextTrack.id : undefined
  useEffect(() => {
    if (audioMode && nextId) loadAudioCandidates(nextId)
  }, [audioMode, nextId])

  // Precarga rápida: apenas 2s después de que empieza la canción se prepara la siguiente
  // Si el usuario salta seguido, el audio ya está en buffer o descargándose
  const soundingId = useMusicStore((s) => s.soundingId)
  const remoteMode = useDevicesStore((s) => s.remote)
  const nextKey = nextTrack && !nextTrack.streamUrl && !nextTrack.pending ? `${nextTrack.id}|${nextTrack.audioUrl ?? ''}` : ''
  useEffect(() => {
    if (!nextKey || !currentId || soundingId !== currentId) return
    const [id, fileUrl] = nextKey.split('|')
    let warm: HTMLAudioElement | null = null
    let cancelled = false
    const timer = setTimeout(async () => {
      let url = fileUrl
      // Ya descargada (o descargándose antes de su turno): no hay nada que preparar
      if (url && useOfflineStore.getState().items[url]) return
      // Convertida de YouTube (/api/stream?id=…): en la app suena desde el teléfono, que deja
      // listo su comienzo (antes no se preparaba por ningún lado)
      const conv = url ? convertedYtId(url) : null
      if (conv && nativePrefetch(conv)) return
      if (url && !conv && precacheEnabled()) return
      // (Los archivos suenan directo: se precargan con el navegador, más abajo)
      if (!url && /^[A-Za-z0-9_-]{11}$/.test(id) && nativePrefetch(id)) return
      if (!url && /^[A-Za-z0-9_-]{11}$/.test(id)) {
        const list = await loadAudioCandidates(id).catch(() => [] as AudioCandidate[])
        url = orderCandidates(list, useMusicStore.getState().audioBoost)[0]?.url ?? ''
      }
      if (!url || cancelled) return
      warm = new Audio()
      warm.preload = 'auto'
      warm.muted = true
      warm.src = url
    }, 2000)
    return () => {
      cancelled = true
      clearTimeout(timer)
      // Se suelta un poco después: si justo ahora pasa a sonar, su descarga ya quedó guardada
      const w = warm
      if (w)
        setTimeout(() => {
          w.removeAttribute('src')
          w.load()
        }, 15000)
    }
  }, [nextKey, currentId, soundingId])

  // Canción a punto de tocarse en una lista (lib/warm): en el navegador se deja lista la dirección
  // de su audio (queda guardada: al tocarla suena sin esperar esa búsqueda)
  useEffect(() => {
    const onWarm = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      if (typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id)) loadAudioCandidates(id).catch(() => [])
    }
    window.addEventListener('cpn-warm', onWarm)
    return () => window.removeEventListener('cpn-warm', onWarm)
  }, [])

  // Al abrir la app: la canción que quedó en la barra se prepara ya (al tocar play suena al instante)
  const hydratedForWarm = useMusicStore((s) => s.hasHydrated)
  const warmedRef = useRef(false)
  useEffect(() => {
    if (!hydratedForWarm || warmedRef.current) return
    warmedRef.current = true
    const st = useMusicStore.getState()
    const cur = st.queue[st.currentIndex]
    // Radio en la barra: el teléfono deja lista la conexión (al dar play suena al instante)
    if (cur?.streamUrl) return nativeRadioWarm(cur.streamUrl)
    if (!cur || cur.streamUrl || cur.pending || isLocalTrack(cur.id)) return
    // Disco de archive.org (radios y discos de Internet Archive): el teléfono deja listo su comienzo
    // (antes no se preparaba y al dar play se pedía desde cero a archive.org, que es lento), y
    // también el de la que sigue
    if (cur.audioUrl && !convertedYtId(cur.audioUrl)) {
      if (useOfflineStore.getState().items[cur.audioUrl]) return
      nativePrefetchFile(cur.audioUrl)
      // Suena directo desde archive.org: se empieza a bajar ya (lo mismo que se hace con la que sigue),
      // así al dar play no espera la conexión ni el desvío de archive.org a su servidor
      if (/^https?:\/\//.test(cur.audioUrl)) {
        const warm = new Audio()
        warm.preload = 'auto'
        warm.muted = true
        warm.src = cur.audioUrl
        setTimeout(() => {
          warm.removeAttribute('src')
          warm.load()
        }, 90000)
      }
      const next = st.queue[st.currentIndex + 1]
      if (next?.audioUrl && !convertedYtId(next.audioUrl)) setTimeout(() => nativePrefetchFile(next.audioUrl!), 1500)
      return
    }
    const yt = (cur.audioUrl && convertedYtId(cur.audioUrl)) || (!cur.audioUrl ? ytIdOf(cur) : null)
    if (yt && !nativePrefetch(yt)) loadAudioCandidates(yt).catch(() => [])
  }, [hydratedForWarm])

  // ===== Precarga de toda la lista =====
  // 2 s después de que suena un tema se preparan los que vienen (hasta 15), en orden y de a uno:
  // - App de Android (versión nueva de PulsoMedia o PulsoMusic): el teléfono busca el audio de cada uno y guarda su comienzo
  //   (~25 s); al llegar su turno, o al saltar varios seguidos, empieza al instante.
  // - Web: se deja lista la dirección del audio de cada uno (la espera más larga al cambiar).
  // Con «Ahorro de datos» no se precarga nada; con datos móviles, solo los próximos 5.
  const listKey = queue
    .slice(currentIndex + 1, currentIndex + 1 + LIST_PREFETCH)
    .map((t) => `${t.id}|${t.audioUrl ?? ''}|${t.streamUrl || t.pending ? 1 : 0}`)
    .join(',')
  useEffect(() => {
    if (!listKey || !currentId || soundingId !== currentId) return
    let cancelled = false
    const timer = setTimeout(async () => {
      const c = (navigator as unknown as { connection?: { saveData?: boolean; type?: string; effectiveType?: string } }).connection
      if (c?.saveData) return
      const cellular = c?.type === 'cellular' || c?.effectiveType === '3g' || c?.effectiveType === '2g'
      const native = isNativeApp()
      const fullList = native && nativeListPrefetch()
      // Apps antiguas guardan solo 3 comienzos: ahí se siguen preparando solo los 2 próximos
      // Como antes de la pausa de Vercel (plan Pro): en el navegador también se prepara la lista
      const limit = native && !fullList ? 2 : cellular ? 5 : LIST_PREFETCH
      const offline = useOfflineStore.getState().items
      const items = listKey.split(',').slice(0, limit)
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (cancelled) return
        const [id, fileUrl, skip] = item.split('|')
        if (skip === '1' || isLocalTrack(id) || (fileUrl && offline[fileUrl])) continue
        const conv = fileUrl ? convertedYtId(fileUrl) : null
        if (fileUrl && !conv) {
          if (native) nativePrefetchFile(fileUrl)
          continue
        }
        const yt = conv ?? ytIdOf({ id })
        if (!yt) continue
        if (native) {
          // La que sigue: ya y con prioridad normal; las demás, en fila con prioridad baja
          if (i === 0) nativePrefetch(yt)
          else nativePrefetchLater(yt)
          continue
        }
        // (En el navegador la convertida suena directo desde /api/stream: no hay dirección que buscar)
        if (conv) continue
        await loadAudioCandidates(yt).catch(() => [])
        await new Promise((r) => setTimeout(r, 300))
      }
    }, 2000)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [listKey, currentId, soundingId])

  // ===== Radio en vivo: reconectar en vez de saltar =====
  // Las emisoras cortan la conexión a veces (cambio de Wi-Fi a datos, servidor que reinicia,
  // señal débil). Si la radio ya estaba sonando, se vuelve a conectar a la misma emisora;
  // solo se salta a la siguiente si nunca llegó a sonar.
  const liveStartedRef = useRef(false)
  const liveRetriesRef = useRef(0)
  const liveRetryTimer = useRef<ReturnType<typeof setTimeout>>()
  const [reconnecting, setReconnecting] = useState(false)
  const reconnectingRef = useRef(false)
  reconnectingRef.current = reconnecting
  useEffect(() => {
    liveStartedRef.current = false
    liveRetriesRef.current = 0
    clearTimeout(liveRetryTimer.current)
    setReconnecting(false)
  }, [currentId])
  const reconnectLive = useCallback(() => {
    const url = liveSrc
    if (!url) return
    clearTimeout(liveRetryTimer.current)
    setReconnecting(true)
    const wait = Math.min(30000, 1500 * 2 ** liveRetriesRef.current)
    liveRetriesRef.current++
    liveRetryTimer.current = setTimeout(() => {
      const el = playerRef.current as unknown as HTMLAudioElement | null
      if (!el || !useMusicStore.getState().isPlaying) return
      el.src = url
      el.load()
      el.play().catch(() => {})
    }, wait)
  }, [liveSrc])

  // Canción del teléfono que se corta a mitad (la conexión con YouTube se cayó un momento, algo
  // común en segundo plano): se vuelve a pedir desde el mismo segundo, varias veces, en vez de
  // darla por perdida y saltar a la siguiente (sonaba un rato y saltaba)
  const midRetryRef = useRef<{ id: string; n: number; at: number; pos: number }>({ id: '', n: 0, at: 0, pos: 0 })
  const retryMidSong = useCallback((): boolean => {
    const el = playerRef.current as unknown as HTMLMediaElement | null
    if (!el || !currentId || !isNativeSrc || isLive) return false
    const src = el.currentSrc || el.src || ''
    if (!/^http:\/\/127\.0\.0\.1:\d+\/yt\//.test(src)) return false
    const r = midRetryRef.current
    // (Si sonó bien un buen rato desde el último corte, se vuelve a contar desde cero)
    if (r.id !== currentId || Date.now() - r.at > 120000) midRetryRef.current = { id: currentId, n: 0, at: 0, pos: 0 }
    const cur = midRetryRef.current
    // Segundo en que iba (tras un reintento fallido el reproductor queda en 0: se usa el guardado)
    const at = el.currentTime > 1 ? el.currentTime : cur.pos
    if (!(at > 1)) return false
    // Hasta ~1 minuto sin conexión: la canción espera en vez de saltar
    if (cur.n >= 12) return false
    cur.n++
    cur.at = Date.now()
    cur.pos = at
    const n = cur.n
    lastProgressRef.current = Date.now()
    setTimeout(() => {
      const st = useMusicStore.getState()
      if (st.queue[st.currentIndex]?.id !== currentId) return
      try {
        el.src = src.replace(/\?.*$/, '') + `?r=m${n}`
        const seek = () => {
          el.removeEventListener('loadedmetadata', seek)
          try {
            el.currentTime = at
          } catch {}
        }
        el.addEventListener('loadedmetadata', seek)
        if (st.isPlaying) el.play()?.catch?.(() => {})
      } catch {}
    }, n === 1 ? 0 : Math.min(6000, 1000 * n))
    return true
  }, [currentId, isNativeSrc, isLive])

  const handleAudioError = useCallback(() => {
    if (retryMidSong()) return
    // La app de Android no dejó pasar su audio de YouTube por el ecualizador: se sigue sin él
    if (eqActive && isNativeSrc && !currentVideo?.audioUrl) {
      pendingSeekRef.current = useMusicStore.getState().played
      return setEqNativeBlocked(true)
    }
    // Archivo: se prueba la fuente siguiente (por el teléfono → directo → por el servidor)
    if (currentVideo?.audioUrl && currentId && remoteIndex + 1 < remoteCandidates.length) {
      pendingSeekRef.current = useMusicStore.getState().played
      return setRemoteAttempt({ id: currentId, n: remoteIndex + 1 })
    }
    if (isLocal && currentId) return skipUnplayable(currentId)
    if (isLive && currentId) {
      if (liveStartedRef.current) return reconnectLive()
      // Emisora que no llega a sonar: pasar a la siguiente o detener
      const st = useMusicStore.getState()
      if (st.currentIndex < st.queue.length - 1) skipUnplayable(currentId)
      else {
        setSkipNotice(st.queue[st.currentIndex]?.title ?? null)
        st.setIsPlaying(false)
      }
      return
    }
    if (!audioSrc || audioSrc.id !== currentId) return
    if (audioSrc.index + 1 < audioSrc.candidates.length) {
      pendingSeekRef.current = useMusicStore.getState().played
      setAudioSrc({ ...audioSrc, index: audioSrc.index + 1 })
    } else if (audioSrc.candidates[audioSrc.index]?.source === 'device') {
      // La app de Android no pudo sacar el audio: se prueban las fuentes de internet
      const { id } = audioSrc
      pendingSeekRef.current = useMusicStore.getState().played
      loadWebCandidates(id).then((list) => {
        const st = useMusicStore.getState()
        if (st.queue[st.currentIndex]?.id !== id) return
        if (list.length) setAudioSrc({ id, candidates: orderCandidates(list, st.audioBoost), index: 0 })
        else markAudioFailed(id)
      })
    } else {
      forgetAudio(audioSrc.id)
      markAudioFailed(audioSrc.id)
    }
  }, [audioSrc, currentId, markAudioFailed, isLive, isLocal, skipUnplayable, reconnectLive, remoteIndex, remoteCandidates, currentVideo?.audioUrl, eqActive, isNativeSrc, retryMidSong])

  // Vigilante: si el audio no avanza en 15 s (fuente caída o que no carga), probar otra o saltar
  const lastProgressRef = useRef(Date.now())
  // Canción a la que ya se le dio un reinicio por no arrancar
  const kickedRef = useRef<string | null>(null)
  const handleAudioErrorRef = useRef(handleAudioError)
  handleAudioErrorRef.current = handleAudioError
  useEffect(() => {
    if (!useAudio || !isPlaying || !currentId) return
    lastProgressRef.current = Date.now()
    let lastTime = -1
    let lastBuffered = -1
    let advanced = false
    lastProgressRef.current = Date.now()
    const timer = setInterval(() => {
      // Suena el video del reproductor (la canción espera a propósito): no está caída
      if (videoOwnsRef.current) {
        lastProgressRef.current = Date.now()
        return
      }
      // Interrumpida por otra app (WhatsApp, llamada) o buscando la canción: no es una fuente caída
      if (interruptedAtRef.current || useMusicStore.getState().queue[useMusicStore.getState().currentIndex]?.pending) {
        lastProgressRef.current = Date.now()
        return
      }
      // Se mira el avance real del audio (no solo el evento timeupdate, que con la pantalla
      // apagada puede llegar tarde y hacía creer que la radio se había cortado)
      const el = playerRef.current as unknown as HTMLAudioElement | null
      if (el && !el.paused && el.currentTime !== lastTime) {
        if (lastTime >= 0) {
          lastProgressRef.current = Date.now()
          advanced = true
        }
        lastTime = el.currentTime
      }
      // Si sigue descargando (conexión lenta, p. ej. 3G), no está caída: se espera
      if (el && !isLive && el.buffered.length) {
        const end = el.buffered.end(el.buffered.length - 1)
        if (end > lastBuffered + 0.05) {
          if (lastBuffered >= 0) lastProgressRef.current = Date.now()
          lastBuffered = end
        }
      }
      // Marcada como sonando pero el audio está detenido (al reabrir la app, tras una
      // actualización…): se vuelve a arrancar
      if (el && el.paused && useMusicStore.getState().isPlaying && el.readyState >= 2) el.play()?.catch?.(() => {})
      // No arrancó en 6 s: se reinicia la canción (lo mismo que hacía falta hacer a mano: volver
      // atrás). Una vez por canción, antes de dar la fuente por caída
      // (No con el audio de un video que el teléfono todavía está buscando: reiniciarlo cortaba esa
      // búsqueda y empezaba de cero, y la canción demoraba más de un minuto)
      if (!isLive && !isNativeSrc && !advanced && Date.now() - lastProgressRef.current > 6000 && kickedRef.current !== currentId && el) {
        kickedRef.current = currentId ?? null
        lastProgressRef.current = Date.now()
        try {
          el.load()
          el.currentTime = 0
        } catch {}
        el.play()?.catch?.(() => {})
        return
      }
      // Una fuente de YouTube que no arranca en 7 s se cambia por la siguiente (hay varias). Un
      // archivo (disco de archive.org, MP3, música del teléfono) tiene una sola: se le da más tiempo
      // El audio que saca el teléfono (servidor local) puede tardar más en empezar, sobre todo
      // mientras se descargan otras canciones: se le dan 12 s antes de pedirla otra vez (el teléfono
      // ya deja de lado lo que prepara en segundo plano y cambia de servidor si uno no contesta).
      // Con la app en segundo plano, 20 s: al tocar una canción y salir enseguida, el teléfono la
      // busca con menos fuerza y tarda más; se saltaba sin haber fallado
      const startLimit = isNativeSrc ? (document.visibilityState === 'hidden' ? 20000 : 12000) : START_MS
      // La versión de alta calidad de archive.org que no arranca en 8 s se cambia por la de siempre
      // (antes se esperaban 40 s: parecía que los discos no cargaban)
      const hqStart = !!audioUrl?.includes('/api/archive-best') && lastTime <= 0
      // Congelada a mitad (sonaba y se acabó lo descargado sin que llegue nada más): se reconecta a
      // los 8 s (una descarga lenta que sigue avanzando no cuenta: no llega aquí)
      const frozenMid = !!el && !isLive && !isLocal && el.currentTime > 0.2 && el.readyState < 3
      const limit = isLive ? LIVE_STALL_MS : frozenMid ? 8000 : hqStart ? 8000 : isLocal ? (lastTime <= 0 ? FILE_START_MS : FILE_STALL_MS) : lastTime <= 0 ? startLimit : STALL_MS
      if (Date.now() - lastProgressRef.current < limit) return
      // El teléfono sigue buscando esta canción (sin error, solo lento): se le espera hasta 40 s.
      // Antes, a los 12 s se cambiaba al audio de internet y se empezaba todo de nuevo: la
      // canción tardaba 30 s o más en sonar (aunque el teléfono la tenía lista a los 14 s)
      if (isNativeSrc && lastTime <= 0 && Date.now() - lastProgressRef.current < 40000) {
        const cur = useMusicStore.getState().queue[useMusicStore.getState().currentIndex]
        const wid = cur ? (cur.audioUrl && convertedYtId(cur.audioUrl)) || ytIdOf(cur) : null
        const n = getNative() as unknown as { audioWorking?(id: string): boolean } | null
        try {
          if (wid && n?.audioWorking?.(wid)) return
        } catch {}
      }
      // Ya empezó y quedó congelada a mitad (señal débil: la conexión se colgó sin dar error y no
      // queda audio guardado): se reconecta desde el mismo segundo, sin saltar la canción. Antes
      // solo se le volvía a dar play y podía quedar congelada mucho rato
      if (el && !el.error && !isLive && el.currentTime > 0.2 && el.readyState < 3 && navigator.onLine !== false) {
        lastProgressRef.current = Date.now()
        if (retryMidSong()) return
        // iPhone: se pasa a la otra fuente desde el mismo segundo (rearmar la misma no lo arregla)
        if (!isNativeSrc && !isLocal && isIOS() && audioUrl) {
          pendingSeekRef.current = useMusicStore.getState().played
          handleAudioErrorRef.current()
          return
        }
        if (!isNativeSrc && !isLocal) {
          const at = el.currentTime
          try {
            el.load()
            const seek = () => {
              el.removeEventListener('loadedmetadata', seek)
              try {
                el.currentTime = at
              } catch {}
            }
            el.addEventListener('loadedmetadata', seek)
          } catch {}
          if (useMusicStore.getState().isPlaying) el.play()?.catch?.(() => {})
          return
        }
      }
      // Ya empezó o ya tiene audio para sonar (llegó justo ahora): no se da por perdida (antes se
      // saltaba una canción que acababa de arrancar)
      if (el && !el.error && (el.currentTime > 0.2 || el.readyState >= 3)) {
        lastProgressRef.current = Date.now()
        if (el.paused && useMusicStore.getState().isPlaying) el.play()?.catch?.(() => {})
        return
      }
      lastProgressRef.current = Date.now()
      if (audioUrl) handleAudioErrorRef.current()
      else markAudioFailed(currentId)
    }, 3000)
    return () => clearInterval(timer)
  }, [useAudio, isPlaying, currentId, audioUrl, markAudioFailed, isLive, isLocal, isNativeSrc, retryMidSong])

  // Volvió la señal (salió del túnel, cambió de antena o de Wi-Fi a datos): si la canción estaba
  // esperando datos, se reconecta al instante desde el mismo segundo (no a los 15 s)
  useEffect(() => {
    if (isLive) return
    const onOnline = () => {
      const el = playerRef.current as unknown as HTMLAudioElement | null
      if (!el || !useMusicStore.getState().isPlaying || el.readyState >= 3 || !(el.currentTime > 0.2)) return
      lastProgressRef.current = Date.now()
      if (!retryMidSong()) el.play()?.catch?.(() => {})
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [isLive, retryMidSong])

  // Al volver la conexión (cambio de Wi-Fi a datos, túnel…) la radio se reconecta al instante
  useEffect(() => {
    if (!isLive) return
    const onOnline = () => {
      const el = playerRef.current as unknown as HTMLAudioElement | null
      if (!el || !useMusicStore.getState().isPlaying) return
      liveRetriesRef.current = 0
      reconnectLive()
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [isLive, reconnectLive])

  // ===== Seguir sonando al recargar la página =====
  const [needsTap, setNeedsTap] = useState(false)
  const autoResumingRef = useRef(false)
  useEffect(() => {
    const save = () => {
      try {
        sessionStorage.setItem(RESUME_KEY, useMusicStore.getState().isPlaying ? '1' : '0')
      } catch {}
    }
    window.addEventListener('pagehide', save)
    return () => window.removeEventListener('pagehide', save)
  }, [])

  const resumeTriedRef = useRef(false)
  const widgetPlayRef = useRef(false)
  useEffect(() => {
    // Play del widget con la app cerrada: suena solo y la app vuelve al fondo
    if (hasHydrated && !widgetPlayRef.current) {
      widgetPlayRef.current = true
      const n = getNative()
      if (n?.takeWidgetPlay?.()) {
        resumeTriedRef.current = true
        window.dispatchEvent(new Event(USER_PLAY_EVENT))
        setIsPlaying(true)
        // La app vuelve al fondo apenas suena de verdad (no antes: escondida no podría empezar).
        // Si no sonó en 8 s no se la manda al fondo (si la abres tú, te quedas en ella).
        const t0 = Date.now()
        const iv = setInterval(() => {
          const el = playerRef.current as unknown as HTMLMediaElement | null
          if (el && !el.paused && el.currentTime > 0 && el.readyState >= 3 && soundSeenRef.current > t0) {
            clearInterval(iv)
            setTimeout(() => n.toBackground?.(), 300)
          } else if (Date.now() - t0 > 8000) clearInterval(iv)
        }, 150)
        return
      }
    }
    if (!hasHydrated || resumeTriedRef.current) return
    resumeTriedRef.current = true
    let flag: string | null = null
    try {
      flag = sessionStorage.getItem(RESUME_KEY)
      sessionStorage.removeItem(RESUME_KEY)
    } catch {}
    if (flag === '1' && useMusicStore.getState().isVisible) {
      autoResumingRef.current = true
      setIsPlaying(true)
    }
  }, [hasHydrated, setIsPlaying])

  // Si el navegador bloquea el inicio automático, sigue con el primer toque en cualquier parte
  const handleAutoplayBlocked = useCallback(() => {
    setIsPlaying(false)
    if (!autoResumingRef.current) return
    autoResumingRef.current = false
    setNeedsTap(true)
    const resume = () => {
      setNeedsTap(false)
      setIsPlaying(true)
    }
    document.addEventListener('pointerdown', resume, { once: true, capture: true })
  }, [setIsPlaying])

  // Alta calidad: reordena las fuentes y, si cambia la mejor, sigue en el mismo segundo
  const currentCandidate = audioSrc?.id === currentId ? audioSrc?.candidates[audioSrc.index] : undefined
  const currentBitrate = currentCandidate?.bitrate ? Math.round(currentCandidate.bitrate / 1000) : 0
  const toggleHighQuality = () => {
    const next = !useMusicStore.getState().audioBoost
    setAudioBoost(next)
    if (!useAudio || isLive || !audioSrc || audioSrc.id !== currentId) return
    const ordered = orderCandidates(audioSrc.candidates, next)
    if (ordered[0]?.url !== audioSrc.candidates[audioSrc.index]?.url) {
      pendingSeekRef.current = useMusicStore.getState().played
      setAudioSrc({ id: audioSrc.id, candidates: ordered, index: 0 })
    }
  }

  const switchMode = useCallback(
    (toAudio: boolean) => {
      pendingSeekRef.current = useMusicStore.getState().played
      setAudioMode(toAudio)
      if (toAudio) {
        setIsExpanded(false)
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      }
    },
    [setAudioMode]
  )
  // Música es solo audio: si quedó guardado el modo video de versiones anteriores, se vuelve a audio
  useEffect(() => {
    if (!useMusicStore.getState().audioMode) setAudioMode(true)
  }, [setAudioMode])

  // Radio en vivo: el corazón guarda la emisora en "Mis radios favoritas"
  const { favoriteRadios, toggleFavoriteRadio } = useLiveStore()
  const trackLiked = useTrackLiked(currentVideo)
  const isCurrentSaved = currentVideo ? (isLive ? favoriteRadios.some((t) => t.id === currentVideo.id) : trackLiked) : false
  const hasResumedRef = useRef(false)

  // ===== Cambio de salida de sonido (Bluetooth, audífonos, parlante del teléfono) =====
  // El ecualizador queda unido a la salida que había al empezar: al cambiarla seguía avanzando en
  // silencio. Se rearma (mismo segundo) y, sin ecualizador, se le da un "empujón" al audio.
  const eqActiveNowRef = useRef(eqActive)
  eqActiveNowRef.current = eqActive
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // Rearmar el audio solo si de verdad dejó de sonar: un rearme sin necesidad se oye como un "click"
    const onRouteChange = (force = false) => {
      void force
      clearTimeout(timer)
      // Con el reproductor del teléfono, el cambio de salida (audífonos, Bluetooth, parlante) lo
      // maneja el teléfono solo, sin cortar. Antes, al volver a la app, la página recibía el aviso
      // de los audífonos conectados mientras estaba afuera, creía el audio trabado y le daba
      // pausa y play: ese era el micro corte
      if (nativePlayerOn()) return
      const el0 = playerRef.current as unknown as HTMLMediaElement | null
      const t0 = el0?.currentTime ?? 0
      // Al conectar Bluetooth, Android deja el sonido en silencio un momento mientras se enlaza con
      // el aparato (1-2 s): eso es normal y se recupera solo. Antes la app revisaba al segundo, creía
      // que el audio se había trabado y lo pausaba y reanudaba (o rearmaba el ecualizador): eso era
      // un SEGUNDO corte. Ahora se espera 3,5 s y solo se interviene si de verdad quedó detenido.
      timer = setTimeout(() => {
        const st = useMusicStore.getState()
        const el = playerRef.current as unknown as HTMLMediaElement | null
        if (!useAudioRef.current || !el || !st.isPlaying) return
        const stuck = !el.paused && el.currentTime - t0 < 0.5
        if (eqActiveNowRef.current) {
          // Con ecualizador: se rearma solo si su sistema de audio quedó detenido de verdad
          if (!equalizerStalled() && !stuck) return
          pendingSeekRef.current = st.played
          resetEqualizer()
          setEqEpoch((n) => n + 1)
        } else if (stuck) {
          el.pause()
          el.play().catch(() => {})
        } else if (el.paused) {
          el.play().catch(() => {})
        }
      }, 3500)
    }
    const onNativeRoute = () => onRouteChange(true)
    // El navegador avisa cambios de dispositivos (también micrófonos, y al volver a la app los que
    // pasaron mientras estaba afuera): solo cuentan si cambiaron las salidas de sonido
    let outputs = ''
    const readOutputs = async () => {
      try {
        const list = await navigator.mediaDevices.enumerateDevices()
        return list
          .filter((d) => d.kind === 'audiooutput')
          .map((d) => d.deviceId + d.label)
          .sort()
          .join('|')
      } catch {
        return ''
      }
    }
    readOutputs().then((o) => (outputs = o))
    const onDeviceChange = async () => {
      const now = await readOutputs()
      if (now === outputs) return
      outputs = now
      onRouteChange()
    }
    window.addEventListener('cpn-audio-route', onNativeRoute)
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange)
    // Vigilante: sonando con el ecualizador detenido (otra salida, llamada). Primero se reanuda; se
    // rearma solo si sigue detenido varias veces seguidas (al salir o volver a la app Android lo
    // detiene un instante y se recupera solo: rearmarlo ahí era el "click")
    let stalledTicks = 0
    const watch = setInterval(() => {
      if (nativePlayerOn() || !eqActiveNowRef.current || !useMusicStore.getState().isPlaying || !equalizerStalled()) {
        stalledTicks = 0
        return
      }
      resumeEqualizer()
      if (++stalledTicks >= 3) {
        stalledTicks = 0
        onRouteChange()
      }
    }, 3000)
    return () => {
      clearTimeout(timer)
      clearInterval(watch)
      window.removeEventListener('cpn-audio-route', onNativeRoute)
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
    }
  }, [])

  // Al prender o apagar el ecualizador se cambia de <audio>: sigue en el mismo segundo
  const eqActiveRef = useRef(eqActive)
  useEffect(() => {
    if (eqActiveRef.current !== eqActive && audioUrl) pendingSeekRef.current = useMusicStore.getState().played
    eqActiveRef.current = eqActive
  }, [eqActive, audioUrl])
  useEffect(() => {
    const el = playerRef.current as unknown as HTMLMediaElement | null
    // (doble seguro: con el ecualizador del teléfono nunca se conecta el de la web)
    if (!eqActive || !el || nativeEq) return
    if (attachEqualizer(el)) updateEqualizer(el, eqGains, eqLeveler, true)
  }, [eqActive, eqGains, eqLeveler, audioUrl, eqEpoch, nativeEq])

  useEffect(() => {
    const el = playerRef.current
    if (!useAudio || !el || !audioUrl) return
    // Música en la TV: el teléfono no suena (el sonido está en la TV)
    if (castKind() === 'music' && useCastStore.getState().device) {
      if (!el.paused) el.pause()
      return
    }
    // Suena el video del reproductor: play y pausa van al video (la canción sigue en pausa)
    if (videoOwnsRef.current) {
      // (la canción sigue en silencio a la par del video, y se pausa con él)
      if (isPlaying) {
        el.muted = true
        if (el.paused) el.play()?.catch?.(() => {})
      } else if (!el.paused) el.pause()
      inlineCtlRef.current?.(isPlaying ? 'playVideo' : 'pauseVideo')
      return
    }
    if (isPlaying && eqActive) resumeEqualizer()
    if (isPlaying && el.paused) {
      el.play()
        .then(() => {
          autoResumingRef.current = false
        })
        .catch((err: DOMException) => {
          if (err?.name === 'NotAllowedError') handleAutoplayBlocked()
        })
    } else if (!isPlaying && !el.paused) {
      el.pause()
    }
  }, [useAudio, audioUrl, isPlaying, handleAutoplayBlocked, eqActive, eqEpoch])

  // Paso del reproductor del teléfono a la página sin cortes: la página carga y empieza en silencio
  // mientras el teléfono sigue sonando; cuando ya avanza, toma el segundo exacto del teléfono, este
  // se apaga y la página sube el volumen (antes el teléfono se pausaba y había un silencio)
  const silentRef = useRef<{ id: string; until: number; t0: number; sync?: number } | null>(null)
  // Cambia cada vez que la posición la decide otro (el teléfono al abrir la app): los saltos que
  // quedaron pendientes de antes ya no se aplican (volvían la canción unos segundos atrás)
  const posGenRef = useRef(0)
  // Tras tomar la canción del teléfono: segundo en que iba y cuándo (protección contra retrocesos)
  const takeGuardRef = useRef<{ t: number; at: number; id: string } | null>(null)
  // Último toque en la pantalla (si tocó, un salto atrás es suyo y no se corrige)
  const lastTouchRef = useRef(0)
  useEffect(() => {
    const on = () => {
      lastTouchRef.current = performance.now()
    }
    window.addEventListener('pointerdown', on, true)
    window.addEventListener('keydown', on, true)
    return () => {
      window.removeEventListener('pointerdown', on, true)
      window.removeEventListener('keydown', on, true)
    }
  }, [])
  const silentOn = () => !!silentRef.current && Date.now() < silentRef.current.until
  useEffect(() => {
    const el = playerRef.current
    if (useAudio && el) el.volume = silentOn() || isMuted ? 0 : volume
  }, [useAudio, audioUrl, volume, isMuted, eqActive, eqEpoch])

  // Segundo exacto y duración de lo que suena (la letra karaoke los lee varias veces por segundo)
  useEffect(() => {
    const w = window as unknown as { __cpnTime?: () => { t: number; d: number; paused: boolean }; __cpnSeek?: (sec: number) => void }
    // Ir a un segundo (al pasar la música de otro dispositivo)
    w.__cpnSeek = (sec: number) => {
      // Transmitiendo: salta la TV (tocar una línea de la letra, por ejemplo)
      if (castingMusicRef.current) {
        tvSync.pos = Math.max(0, sec)
        tvSync.at = Date.now()
        nativeCastControl(`seek:${Math.max(0, sec)}`)
        return
      }
      const el = playerRef.current as unknown as HTMLMediaElement | null
      if (el && isFinite(el.duration) && el.duration > 0) el.currentTime = Math.min(Math.max(0, sec), el.duration - 0.5)
    }
    w.__cpnTime = () => {
      // Transmitiendo a la TV: el segundo de la TV (la letra la sigue a ella, no al teléfono callado)
      if (castingMusicRef.current) {
        const c = castPosition()
        return { t: c.t, d: c.d, paused: tvSync.playing === false }
      }
      const el = playerRef.current as unknown as HTMLMediaElement | null
      return { t: el?.currentTime ?? 0, d: el && isFinite(el.duration) ? el.duration : 0, paused: !el || el.paused }
    }
    return () => {
      delete w.__cpnTime
      delete w.__cpnSeek
    }
  }, [])

  // Register seekTo using the native HTMLVideoElement API
  useEffect(() => {
    registerSeek((fraction: number) => {
      const el = playerRef.current
      if (el && isFinite(el.duration) && el.duration > 0) {
        el.currentTime = fraction * el.duration
        if (videoOwnsRef.current) inlineCtlRef.current?.('seekTo', fraction * el.duration)
      }
    })
  }, [registerSeek])

  // Sync localPlayed from store when not manually seeking
  useEffect(() => {
    if (!isSeeking) setLocalPlayed(played)
  }, [played, isSeeking])

  const lastPlayedSaveRef = useRef(0)
  // Última vez que el audio de verdad avanzó (se le avisa al teléfono, 1 vez por segundo)
  const soundSeenRef = useRef(0)
  const soundTimeRef = useRef(-1)
  const soundToldRef = useRef(0)
  const markSounding = useCallback((t: number) => {
    if (t === soundTimeRef.current) return
    soundTimeRef.current = t
    const now = Date.now()
    soundSeenRef.current = now
    if (now - soundToldRef.current > 1000) {
      soundToldRef.current = now
      getNative()?.sounding?.()
    }
  }, [])
  const startAppliedRef = useRef<string | null>(null)
  // ===== Partes sin música (SponsorBlock): intros habladas, escenas, finales largos =====
  const segsRef = useRef<{ id: string; segs: Segment[]; done: Set<number>; prev: number }>({ id: '', segs: [], done: new Set(), prev: 0 })
  useEffect(() => {
    const st = useMusicStore.getState()
    const yt = ytIdOf(st.queue[st.currentIndex])
    segsRef.current = { id: yt ?? '', segs: [], done: new Set(), prev: 0 }
    if (!yt || !getSkipOfftopic()) return
    getSegments(yt).then((segs) => {
      if (segsRef.current.id === yt) segsRef.current.segs = segs
    })
    // La que sigue: lista antes de empezar (la intro se salta desde el primer segundo)
    const next = st.queue[st.currentIndex + 1]
    const nextYt = next ? ytIdOf(next) : null
    if (nextYt) window.setTimeout(() => getSegments(nextYt), 3000)
  }, [currentId]) // eslint-disable-line react-hooks/exhaustive-deps
  const [segNotice, setSegNotice] = useState(false)
  // react-player v3: onTimeUpdate receives a React.SyntheticEvent<HTMLMediaElement>
  const handleTimeUpdate = useCallback(
    (e: React.SyntheticEvent<HTMLMediaElement>) => {
      const el = e.currentTarget
      // (En silencio, mientras recibe la canción del teléfono, no cuenta como «sonando»)
      if (!el.paused && !el.muted && !silentRef.current) markSounding(el.currentTime)
      const st = useMusicStore.getState()
      const cur = st.queue[st.currentIndex]
      // Paso desde el teléfono: la página ya avanza en silencio → toma el segundo del teléfono
      const sh = silentRef.current
      // La página terminó en otra canción (no pudo con la del teléfono y pasó a la siguiente): manda
      // la página, el teléfono se apaga y todo muestra lo mismo
      // (Se mira la canción que el reproductor tiene CARGADA, no la que muestra la pantalla: mientras
      // carga la nueva, el reproductor aún puede tener la anterior)
      const loaded = srcIdRef.current?.replace(/^yta-/, '') ?? ''
      if (sh && cur && loaded === cur.id.replace(/^yta-/, '') && loaded !== sh.id && !el.paused && el.currentTime > 0.3) {
        silentRef.current = null
        try {
          ;(getNative() as unknown as { takeOver?: () => number } | null)?.takeOver?.()
        } catch {}
        el.volume = st.isMuted ? 0 : st.volume
      } else if (sh && cur && cur.id.replace(/^yta-/, '') === sh.id && loaded === sh.id && !el.paused) {
        if (sh.t0 < 0) sh.t0 = el.currentTime
        else if (el.currentTime > sh.t0 + 0.3) {
          // Primero se empareja en silencio con el teléfono (que sigue sonando) y recién ahí se le
          // quita el sonido: antes se apagaba el teléfono y DESPUÉS se saltaba a su segundo, y ese
          // salto obligaba a cargar de nuevo (el corte de 1 o 2 s al abrir la app)
          let np = -1
          try {
            const f = (getNative() as unknown as { nativePos?: () => number } | null)?.nativePos
            const r = typeof f === 'function' ? Number(f()) : NaN
            np = isFinite(r) ? r : -1
          } catch {}
          const finite = isFinite(el.duration) && el.duration > 0
          const pairing = np >= 0 && (!finite || np / 1000 < el.duration - 2) && (sh.sync === undefined || performance.now() - sh.sync < 7000)
          let ready = !pairing
          if (pairing) {
            if (sh.sync === undefined) sh.sync = performance.now()
            const d = el.currentTime - np / 1000
            const a = Math.abs(d)
            if (a <= 0.12 && el.readyState >= 3 && !el.seeking) ready = true
            else if (a > 1.5) {
              // Lejos: salta un poco más adelante (lo que tarda en cargar) y desde ahí se ajusta
              if (!el.seeking) {
                try {
                  el.currentTime = np / 1000 + 0.8
                } catch {}
              }
              el.playbackRate = 1
            } else el.playbackRate = d < 0 ? (d < -0.4 ? 1.5 : 1.15) : d > 0.4 ? 0.7 : 0.88
          }
          if (ready) {
            silentRef.current = null
            let ms = -1
            try {
              ms = Number((getNative() as unknown as { takeOver?: () => number } | null)?.takeOver?.() ?? -1)
            } catch {}
            posGenRef.current++
            el.playbackRate = 1
            try {
              // (ya emparejada no se mueve: mover es lo que cortaba)
              if (ms > 0 && Math.abs(el.currentTime - ms / 1000) > 0.35 && (!finite || ms / 1000 < el.duration - 1)) el.currentTime = ms / 1000 + 0.1
            } catch {}
            if (ms > 0) takeGuardRef.current = { t: Math.max(el.currentTime, ms / 1000), at: performance.now(), id: cur.id }
            el.volume = st.isMuted ? 0 : st.volume
          }
        }
      }
      // Recién tomada del teléfono: nunca vuelve atrás de donde iba (algo viejo pendiente podía
      // llevarla unos segundos antes de lo ya escuchado). Se vigila 10 s
      const tg = takeGuardRef.current
      if (tg && lastTouchRef.current > tg.at) takeGuardRef.current = null
      else if (tg) {
        const gone = (performance.now() - tg.at) / 1000
        if (gone > 10 || !cur || cur.id !== tg.id) takeGuardRef.current = null
        else if (!el.paused && !el.seeking && el.currentTime < tg.t + gone - 2.5) {
          try {
            el.currentTime = tg.t + gone
          } catch {}
        }
      }
      // Ya suena: la tarjeta tocada deja de mostrar "cargando"
      if (el.currentTime > 0.2 && cur && st.soundingId !== cur.id) st.setSoundingId(cur.id)
      // Parte sin música: se salta (una vez por parte; si la persona vuelve a ella, se respeta)
      const sg = segsRef.current
      if (sg.segs.length && !el.paused && !el.seeking && !silentRef.current && cur && ytIdOf(cur) === sg.id && srcIdRef.current?.replace(/^yta-/, '') === cur.id.replace(/^yta-/, '')) {
        const segs = usableSegments(sg.segs, el.duration)
        const to = skipTarget(segs.filter(([a]) => !sg.done.has(a)), sg.prev, el.currentTime)
        if (to != null) {
          const seg = segs.find(([a, b]) => b === to)
          if (seg) sg.done.add(seg[0])
          if (to >= el.duration - 1.5) {
            // El final sin música: pasa a la siguiente
            sg.prev = el.currentTime
            setSegNotice(true)
            window.setTimeout(() => setSegNotice(false), 3000)
            if (st.currentIndex < st.queue.length - 1) st.playNext()
            else el.currentTime = Math.max(0, el.duration - 0.3)
            return
          }
          try {
            el.currentTime = to
          } catch {}
          setSegNotice(true)
          window.setTimeout(() => setSegNotice(false), 3000)
        }
      }
      sg.prev = el.currentTime
      const live = !!cur?.streamUrl
      if (!live && !isSeeking && isFinite(el.duration) && el.duration > 0) {
        const fraction = el.currentTime / el.duration
        setLocalPlayed(fraction)
        // La posición global (que guarda el teléfono y leen otras pantallas) se actualiza 1 vez por segundo
        const now = Date.now()
        if (now - lastPlayedSaveRef.current > 1000) {
          lastPlayedSaveRef.current = now
          setPlayed(fraction)
        }
      }
      lastProgressRef.current = Date.now()
      if (el.currentTime > 0 && !liveStartedRef.current) liveStartedRef.current = true
      if (liveRetriesRef.current > 0 && el.currentTime > 0) {
        liveRetriesRef.current = 0
        setReconnecting(false)
      }
    },
    [isSeeking, setPlayed, markSounding]
  )

  const handleDurationChange = useCallback(
    (e: React.SyntheticEvent<HTMLMediaElement>) => {
      // Radio en vivo: la "duración" crece sin parar mientras llega el audio; no se usa.
      // (Guardarla en cada cambio recalculaba toda la app muchas veces por segundo y cortaba el sonido.)
      if (useMusicStore.getState().queue[useMusicStore.getState().currentIndex]?.streamUrl) return
      const d = e.currentTarget.duration
      if (isFinite(d) && d > 0 && Math.abs(d - useMusicStore.getState().duration) > 0.5) {
        setDuration(d)
        setLocalDuration(d)
      }
    },
    [setDuration]
  )

  // ===== Reproducción en segundo plano =====
  // YouTube pausa el video cuando la app pasa a segundo plano o se bloquea la pantalla.
  // Si esa pausa llega justo después de ocultarse la página (y no la pidió el usuario),
  // volvemos a darle play. Una pausa posterior (p. ej. desde la pantalla de bloqueo) se respeta.
  const isPlayingRef = useRef(isPlaying)
  isPlayingRef.current = isPlaying
  const hiddenAtRef = useRef(0)
  const keepPlayingRef = useRef(false)

  const resumeIfNeeded = useCallback(() => {
    const el = playerRef.current
    if (!el || !keepPlayingRef.current || useAudioRef.current) return
    if (el.paused) el.play()?.catch?.(() => {})
  }, [])

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    // ¿Sonaba justo al salir? (se anota al instante: si se esperaba la ventanita y no se abrió,
    // la decisión llega 2,5 s después y para entonces YouTube ya pudo haberse pausado solo)
    let playingAtHide = false
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && !hiddenAtRef.current && !playingAtHide) playingAtHide = isPlayingRef.current
      if (document.visibilityState === 'visible') playingAtHide = false
      if (appHidden()) {
        const wanted = isPlayingRef.current || playingAtHide
        hiddenAtRef.current = Date.now()
        keepPlayingRef.current = wanted
        hiddenWantRef.current = wanted
        if (keepPlayingRef.current) {
          for (const ms of [250, 800, 1600, 3000]) timers.push(setTimeout(resumeIfNeeded, ms))
          // Canción que solo suena con YouTube (sin audio para segundo plano) y YouTube se detuvo
          // al bloquear: se pasa a la siguiente (con audio propio) en vez de quedar en silencio
          timers.push(
            setTimeout(() => {
              const st = useMusicStore.getState()
              const el = playerRef.current
              if (!useAudioRef.current && hiddenWantRef.current && el?.paused && document.visibilityState === 'hidden') {
                if (st.currentIndex < st.queue.length - 1) st.playNext()
              }
              // (antes se esperan 25 s: si el audio de esta canción llega, se pasa a él sin saltarla)
            }, 25000)
          )
        }
      } else {
        timers.splice(0).forEach(clearTimeout)
        hiddenAtRef.current = 0
        hiddenWantRef.current = false
        if (keepPlayingRef.current) {
          resumeIfNeeded()
          setIsPlaying(true)
        }
        keepPlayingRef.current = false
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener(PIP_EVENT, onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener(PIP_EVENT, onVisibility)
      timers.forEach(clearTimeout)
    }
  }, [resumeIfNeeded, setIsPlaying])

  // ===== Reanudar después de una interrupción de otra app =====
  // Otra app tomó el sonido (video de Facebook, llamada, grabación): mientras el usuario siga en
  // esa app la música NO vuelve sola (sonaba encima y pausaba lo otro). Android devuelve el audio
  // tras una llamada; si no, se reanuda al volver a esta app (si la interrupción fue reciente).
  const interruptedAtRef = useRef(0)
  useEffect(() => {
    const tryResume = () => {
      const el = playerRef.current
      const st = useMusicStore.getState()
      if (videoOwnsRef.current || !interruptedAtRef.current || !useAudioRef.current || !st.isPlaying || !el?.paused) return
      const since = Date.now() - interruptedAtRef.current
      interruptedAtRef.current = 0
      if (since > 10 * 60 * 1000) return st.setIsPlaying(false)
      el.play().catch(() => {})
    }
    // Interrupción larga con la app en segundo plano: queda en pausa (no suena de sorpresa al volver)
    const timer = setInterval(() => {
      if (interruptedAtRef.current && Date.now() - interruptedAtRef.current > 10 * 60 * 1000 && playerRef.current?.paused) {
        interruptedAtRef.current = 0
        useMusicStore.getState().setIsPlaying(false)
      }
    }, 30000)
    const onVisible = () => document.visibilityState === 'visible' && tryResume()
    document.addEventListener('visibilitychange', onVisible)
    // Si justo después de la pausa se desconectaron los audífonos, era eso: queda en pausa
    onUnplug = () => {
      if (interruptedAtRef.current && Date.now() - interruptedAtRef.current < 3000) {
        interruptedAtRef.current = 0
        useMusicStore.getState().setIsPlaying(false)
      }
    }
    return () => {
      onUnplug = null
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const handleEnded = useCallback(() => {
    // Terminó la canción en silencio que acompaña al video: manda el video (que avisa al terminar)
    if (videoOwnsRef.current) return
    const { queue: q, currentIndex: i, repeatMode } = useMusicStore.getState()
    // Una radio en vivo no "termina": si el servidor corta, se vuelve a conectar
    if (q[i]?.streamUrl) return reconnectLive()
    if (repeatMode === 'one') {
      const el = playerRef.current
      if (el) {
        el.currentTime = 0
        el.play()?.catch?.(() => {})
      }
      return
    }
    if (i >= q.length - 1 && (isRadioLoadingRef.current || q[i]?.archiveRadio)) waitingForRadioRef.current = true
    playNext()
  }, [playNext, reconnectLive])
  // ===== Seguir después de una pausa larga =====
  // Al pausar, la conexión con la que llegaba la canción queda abierta; si pasa un rato, el servidor
  // la corta sin avisar y al dar play el reproductor esperaba en vano (30 s o más). Tras más de
  // 10 s en pausa, el play pide la canción de nuevo desde el segundo en que iba (conexión nueva:
  // con lo guardado en el teléfono, al instante)
  const pausedAtRef = useRef(0)
  const resumeReloadRef = useRef(false)
  // Canción (dirección) que quedó en pausa
  const pausedSrcRef = useRef('')
  const handlePlay = useCallback(() => {
    interruptedAtRef.current = 0
    setIsPlaying(true)
    const el = playerRef.current as unknown as HTMLMediaElement | null
    const since = pausedAtRef.current ? Date.now() - pausedAtRef.current : 0
    pausedAtRef.current = 0
    if (!el || since < 10000 || resumeReloadRef.current || el.ended) return
    // Reproductor del teléfono: él mismo renueva la conexión (no hay que recargar nada)
    if (nativePlayerOn()) return
    // Pasando la canción desde el teléfono: la posición la da él
    if (silentRef.current) return
    const src = el.currentSrc || el.src || ''
    const t = el.currentTime
    const gen = posGenRef.current
    // Solo si es la MISMA canción que quedó en pausa: si entretanto cambió (por ejemplo al abrir la
    // app mientras sonaba el teléfono), el segundo era de otra canción y la nueva saltaba al final
    // y pasaba a la siguiente
    const same = !!pausedSrcRef.current && src.replace(/\?.*$/, '') === pausedSrcRef.current.replace(/\?.*$/, '')
    if (!same || !/^https?:/.test(src) || !(t > 1) || useMusicStore.getState().queue[useMusicStore.getState().currentIndex]?.streamUrl) return
    resumeReloadRef.current = true
    const done = () => {
      resumeReloadRef.current = false
    }
    el.addEventListener(
      'loadedmetadata',
      () => {
        try {
          // (Si entretanto el teléfono dio otra posición, no se vuelve a la vieja)
          if (gen === posGenRef.current && (!isFinite(el.duration) || t < el.duration - 1)) el.currentTime = t
        } catch {}
        el.play()?.catch?.(() => {})
        setTimeout(done, 500)
      },
      { once: true }
    )
    setTimeout(done, 15000)
    el.load()
  }, [setIsPlaying])
  const handlePause = useCallback((e?: React.SyntheticEvent<HTMLMediaElement>) => {
    // (La pausa del propio «pedir de nuevo» no cuenta)
    if (resumeReloadRef.current) return
    pausedAtRef.current = Date.now()
    try {
      const pe = e?.currentTarget ?? (playerRef.current as unknown as HTMLMediaElement | null)
      pausedSrcRef.current = pe?.currentSrc || pe?.src || ''
    } catch {}
    // Al terminar una canción también llega "pause": lo gestiona onEnded
    if (e?.currentTarget?.ended) return
    // La pausa la hizo la app porque suena el video del reproductor
    if (videoOwnsRef.current) return
    // Pausa causada por la reconexión de una radio: no es del usuario
    if (reconnectingRef.current) return
    if (useAudioRef.current) {
      // Si la app todavía "quiere" sonar, la pausa no la pidió el usuario (los botones y la
      // pantalla de bloqueo cambian primero el estado): la cortó otra app, p. ej. al grabar o
      // escuchar un audio de WhatsApp, una llamada o una alarma. Se reanuda sola después.
      if (useMusicStore.getState().isPlaying && !unpluggedRecently()) {
        const el = e?.currentTarget ?? (playerRef.current as unknown as HTMLMediaElement | null)
        // Justo al salir de la app o bloquear (no es otra app sonando): se sigue AL INSTANTE.
        // Antes se esperaba como si fuera una llamada (20 s o más)
        const sinceHide = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : document.visibilityState === 'hidden' ? 0 : -1
        // (solo la pausa inmediata del sistema al ocultarse; una posterior es otra app tomando el sonido)
        if (el && (el.muted || (sinceHide >= 0 && sinceHide < 1500))) {
          el.muted = false
          for (const ms of [50, 400, 1200, 2500]) setTimeout(() => el.paused && useMusicStore.getState().isPlaying && el.play()?.catch?.(() => {}), ms)
          return
        }
        interruptedAtRef.current = Date.now()
        return
      }
      keepPlayingRef.current = false
      setIsPlaying(false)
      return
    }
    const hiddenFor = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : -1
    // Pausa automática de YouTube al ir a segundo plano (también mientras se espera o se ve la
    // ventanita flotante): no la pidió el usuario (los botones y la pantalla de bloqueo cambian
    // primero el estado a «pausa»), así que la música sigue: se reanuda y, si la app ya no se ve,
    // pasa al audio propio
    const stillWanted = useMusicStore.getState().isPlaying
    if (document.visibilityState === 'hidden' && (stillWanted || (keepPlayingRef.current && hiddenFor >= 0 && hiddenFor < AUTO_RESUME_WINDOW_MS))) {
      keepPlayingRef.current = true
      setTimeout(resumeIfNeeded, 50)
      return
    }
    // YouTube se pausó con la app todavía visible y la app quiere sonar: puede ser el teléfono
    // bloqueándose (pausa el video un instante ANTES de avisar que la pantalla se apagó). Se espera
    // un momento: si la app quedó oculta, era el bloqueo y la música sigue (pasa al audio propio);
    // si no, la pausó el usuario desde el video
    if (stillWanted) {
      setTimeout(() => {
        if (document.visibilityState === 'hidden') {
          keepPlayingRef.current = true
          hiddenWantRef.current = true
          window.dispatchEvent(new Event(PIP_EVENT))
          return
        }
        if (useMusicStore.getState().isPlaying && (playerRef.current as unknown as HTMLMediaElement | null)?.paused) {
          keepPlayingRef.current = false
          setIsPlaying(false)
        }
      }, 900)
      return
    }
    // Pausa real del usuario (también desde la pantalla de bloqueo)
    keepPlayingRef.current = false
    setIsPlaying(false)
  }, [setIsPlaying, resumeIfNeeded])

  const handleLoadedMetadata = useCallback(
    (e: React.SyntheticEvent<HTMLMediaElement>) => {
      const el = e.currentTarget
      // Video que se venía viendo en grande: sigue desde ese segundo
      const st = useMusicStore.getState()
      const cur = st.queue[st.currentIndex]
      // (por segundo de inicio: un video que pasa a audio varias veces sigue cada vez donde iba)
      if (cur?.startAt && startAppliedRef.current !== `${cur.id}@${cur.startAt}`) {
        startAppliedRef.current = `${cur.id}@${cur.startAt}`
        el.currentTime = cur.startAt
        hasResumedRef.current = true
        return
      }
      // Cambio de modo audio/video o de fuente: seguir donde iba
      if (pendingSeekRef.current >= 0) {
        const f = pendingSeekRef.current
        pendingSeekRef.current = -1
        if (f > 0 && isFinite(el.duration) && el.duration > 0) el.currentTime = f * el.duration
        hasResumedRef.current = true
        return
      }
      if (hasResumedRef.current) return
      const resume = consumeResume()
      if (resume > 0 && isFinite(el.duration) && el.duration > 0) {
        el.currentTime = resume * el.duration
        setPlayed(resume)
        setLocalPlayed(resume)
      }
      hasResumedRef.current = true
    },
    [consumeResume, setPlayed]
  )

  useEffect(() => {
    // Reset resume flag whenever the active track changes so future songs
    // don't inherit the previous song's seek position.
    hasResumedRef.current = false
  }, [currentVideo?.id])

  // Pointer events cubren ratón y pantallas táctiles
  const handleSeekStart = () => setIsSeeking(true)

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) =>
    setLocalPlayed(parseFloat(e.target.value))

  const handleSeekEnd = (e: React.SyntheticEvent<HTMLInputElement>) => {
    setIsSeeking(false)
    const fraction = parseFloat(e.currentTarget.value)
    const el = playerRef.current
    if (el && isFinite(el.duration) && el.duration > 0) {
      el.currentTime = fraction * el.duration
      if (videoOwnsRef.current) inlineCtlRef.current?.('seekTo', fraction * el.duration)
    }
    setPlayed(fraction)
    setLocalPlayed(fraction)
  }

  const handlePiP = useCallback(async () => {
    try {
      const el = playerRef.current
      if (!el) return
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture()
      } else {
        await el.requestPictureInPicture()
      }
    } catch {
      // PiP not available
    }
  }, [])

  const handleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
        return
      }
      const wrap = videoWrapRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null
      if (wrap?.requestFullscreen) await wrap.requestFullscreen()
      else if (wrap?.webkitRequestFullscreen) wrap.webkitRequestFullscreen()
      else setIsExpanded(true)
    } catch {
      // Pantalla completa no disponible: al menos ampliamos el video
      setIsExpanded(true)
    }
  }, [])

  // Controles en la pantalla de bloqueo / notificación para usar la app en segundo plano
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentVideo) return
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentVideo.title,
      artist: currentVideo.channelTitle,
      album: 'PulsoMedia',
      artwork: currentVideo.thumbnail
        ? [{ src: currentVideo.thumbnail, sizes: '480x360', type: 'image/jpeg' }]
        : [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
    })
  }, [currentVideo])

  useEffect(() => {
    if (!('mediaSession' in navigator) || !localDuration) return
    try {
      navigator.mediaSession.setPositionState({
        duration: localDuration,
        position: Math.min(localDuration, localPlayed * localDuration),
        playbackRate: 1,
      })
    } catch {}
  }, [localDuration, localPlayed])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
  }, [isPlaying])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => setIsPlaying(true)],
      [
        'pause',
        () => {
          keepPlayingRef.current = false
          hiddenWantRef.current = false
          setIsPlaying(false)
        },
      ],
      ['previoustrack', () => playPrev()],
      ['nexttrack', () => playNext()],
      [
        'seekto',
        (d) => {
          const el = playerRef.current
          if (el && d.seekTime != null) el.currentTime = d.seekTime
        },
      ],
    ]
    for (const [action, handler] of handlers) {
      try {
        ms.setActionHandler(action, handler)
      } catch {
        // Acción no soportada por este navegador
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          ms.setActionHandler(action, null)
        } catch {}
      }
    }
  }, [setIsPlaying, playPrev, playNext])

  const isBarShown = hasHydrated && isVisible && !!currentVideo

  // ===== Pantalla completa "Reproduciendo ahora" =====
  const queueFromFullRef = useRef(false)
  const [isFullOpen, setIsFullOpen] = useState(false)
  // App con «Ver siempre el video»: al abrir el reproductor grande se ve la imagen del video pegada a
  // la canción (que sigue sonando en el teléfono; al cambiar de canción sigue con la de la nueva)
  useEffect(() => {
    if (!alwaysVideo || !isNativeApp() || !isFullOpen || !useAudio || isLive || inlineRef.current) return
    const id = videoIdOf(currentVideo)
    if (!id || !syncedVideoUrl(id)) return
    showInline()
  }, [alwaysVideo, isFullOpen, currentId, useAudio, isLive, currentMatch]) // eslint-disable-line react-hooks/exhaustive-deps
  const openFull = useCallback(() => {
    setIsFullOpen(true)
    // Entrada en el historial para que el botón "atrás" de Android cierre el reproductor.
    // Se copia el estado de Next.js para que su router no recargue la página.
    try {
      window.history.pushState({ ...window.history.state, cpnFullPlayer: true }, '')
    } catch {}
  }, [])
  const closeFull = useCallback(() => {
    if (window.history.state?.cpnFullPlayer) window.history.back()
    else setIsFullOpen(false)
  }, [])
  // Ir a otra página desde el reproductor (álbum, artista): primero se cierra (vuelve atrás en el
  // historial) y recién entonces se navega, si no el "atrás" anularía la navegación
  const navRouter = useRouter()
  const leaveFullTo = useCallback(
    (href: string) => {
      if (window.history.state?.cpnFullPlayer) {
        const go = () => {
          window.removeEventListener('popstate', go)
          setTimeout(() => navRouter.push(href), 0)
        }
        window.addEventListener('popstate', go)
        window.history.back()
      } else {
        setIsFullOpen(false)
        navRouter.push(href)
      }
    },
    [navRouter]
  )
  useEffect(() => {
    const onPop = () => setIsFullOpen(!!window.history.state?.cpnFullPlayer)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    if (!isBarShown) setIsFullOpen(false)
  }, [isBarShown])

  // Video en el reproductor: al cambiar de canción sigue con el video de la nueva (o vuelve a la
  // carátula si no tiene); al cerrar el reproductor sigue la canción desde donde iba el video
  useEffect(() => {
    if (!inlineRef.current) return
    const id = videoIdOf(currentVideo)
    if (id === inlineRef.current.id) return
    // Otra canción: suena su audio hasta que su video arranque
    videoOwnsRef.current = false
    // Canción de archivo cuyo video aún se está buscando: aparece solo cuando se encuentre
    videoWaitRef.current = !id && currentVideo?.audioUrl && !(currentVideo.id in matchVidRef.current) ? currentVideo.id : null
    if (!id) return setInline(null)
    const native = !!syncedVideoUrl(id) && useAudioRef.current
    // (App: si la nueva no tiene el video de la app, vuelve a la carátula; nunca YouTube)
    if (!native && isNativeApp()) return setInline(null)
    setInline({ id, start: 0, place: inlineRef.current.place, native })
  }, [currentId]) // eslint-disable-line react-hooks/exhaustive-deps
  const videoWaitRef = useRef<string | null>(null)
  useEffect(() => {
    if (!currentMatch || !currentVideo || videoWaitRef.current !== currentVideo.id) return
    videoWaitRef.current = null
    if (!inlineRef.current) showInline()
  }, [currentMatch]) // eslint-disable-line react-hooks/exhaustive-deps
  // Al minimizar el reproductor con el video puesto: el video no se pierde. Si se ve en la TV, se
  // abre la ventana de videos (lo que va en la TV, su tiempo y los que siguen en la cola); si se ve
  // en el teléfono, sigue en la ventana flotante sobre la app
  const wasFullOpenRef = useRef(false)
  useEffect(() => {
    const was = wasFullOpenRef.current
    wasFullOpenRef.current = isFullOpen
    if (isFullOpen || !was) return
    const st = useMusicStore.getState()
    const v = st.queue[st.currentIndex]
    const id = ytIdOf(v)
    if (castingMusicRef.current && castAsVideoRef.current && v && id) {
      setVideoModal({ id, title: v.title, channelTitle: v.channelTitle, startTime: tvSyncPos() })
      return
    }
    if (inlineRef.current && inlineRef.current.place !== 'float') moveInline('float')
  }, [isFullOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  // Se abre el reproductor grande con la ventana flotante puesta: el video pasa al reproductor
  useEffect(() => {
    if (isFullOpen && inlineRef.current?.place === 'float') moveInline('sheet')
  }, [isFullOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  // Bloquear o salir con el video en el reproductor: sigue la canción (YouTube no suena en segundo
  // plano) y al volver, otra vez el video desde donde va
  useEffect(() => {
    let resume: { id: string; place?: 'sheet' | 'float' } | null = null
    const onVis = () => {
      if (appHidden()) {
        if (!inlineRef.current) return
        // Video «solo imagen»: la canción nunca dejó de sonar; al bloquear solo deja de verse la imagen
        if (inlineRef.current.native) return
        resume = { id: inlineRef.current.id, place: inlineRef.current.place }
        backToSong()
      } else if (resume) {
        const st = useMusicStore.getState()
        const el = playerRef.current as unknown as HTMLMediaElement | null
        if (videoIdOf(st.queue[st.currentIndex]) === resume.id) setInline({ id: resume.id, start: el && isFinite(el.currentTime) ? el.currentTime : 0, place: resume.place })
        resume = null
      }
    }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener(PIP_EVENT, onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener(PIP_EVENT, onVis)
    }
  }, [backToSong, showInline])

  // Un video tocado en Videos (app de Android): el reproductor grande lo muestra «solo imagen»
  // pegado a su sonido apenas su audio está listo (ver lib/play-video-synced.ts)
  const pendingVideoRef = useRef<string | null>(null)
  const [videoAsk, setVideoAsk] = useState(0)
  useEffect(() => {
    const onShow = (e: Event) => {
      pendingVideoRef.current = (e as CustomEvent<string>).detail
      setVideoAsk((n) => n + 1)
      openFull()
    }
    window.addEventListener(SHOW_VIDEO_EVENT, onShow)
    return () => window.removeEventListener(SHOW_VIDEO_EVENT, onShow)
  }, [openFull])
  useEffect(() => {
    const want = pendingVideoRef.current
    if (!want || !currentId || !audioUrl) return
    if (ytIdOf(currentVideo) !== want) return
    pendingVideoRef.current = null
    if (inlineRef.current?.id === want) return
    showInline()
  }, [currentId, audioUrl, videoAsk]) // eslint-disable-line react-hooks/exhaustive-deps

  // Abrir la pantalla completa cuando otra parte de la app lo pide (enlace compartido)
  const fullPlayerRequested = useMusicStore((s) => s.fullPlayerRequested)
  const pathname = usePathname()
  useEffect(() => {
    // Esperar a salir de /play/… para que la entrada del historial quede en la página de destino
    if (!fullPlayerRequested || !isBarShown || pathname.startsWith('/play')) return
    useMusicStore.getState().requestFullPlayer(false)
    openFull()
  }, [fullPlayerRequested, isBarShown, openFull, pathname])

  const seekFraction = useCallback(
    (fraction: number) => {
      const el = playerRef.current
      if (el && isFinite(el.duration) && el.duration > 0) el.currentTime = fraction * el.duration
      // Suena el video: el salto va al video
      if (videoOwnsRef.current && el && isFinite(el.duration)) inlineCtlRef.current?.('seekTo', fraction * el.duration)
      setPlayed(fraction)
      setLocalPlayed(fraction)
    },
    [setPlayed]
  )

  // Mide el alto real de la barra (cambia en móvil, escritorio y modo ampliado)
  useEffect(() => {
    const el = barRef.current
    if (!isBarShown || !el) {
      setBarHeight(0)
      return
    }
    const ro = new ResizeObserver(() => setBarHeight(el.offsetHeight))
    ro.observe(el)
    setBarHeight(el.offsetHeight)
    return () => ro.disconnect()
  }, [isBarShown])

  const youtubeUrl = currentVideo
    ? `https://www.youtube.com/watch?v=${currentVideo.id}`
    : ''

  // Video a la vista: ventana chica flotante sobre la barra (salvo ampliado o achicado a la barra)
  const floating = !useAudio && !isExpanded && !videoHidden && !isLive && asVideo
  useEffect(() => setVideoHidden(false), [currentId])
  // Ventana de videos abierta mientras la TV avanza por la cola: muestra el tema que va en la TV
  useEffect(() => {
    if (!castingMusicRef.current) return
    setVideoModal((m) => {
      if (!m) return m
      const st = useMusicStore.getState()
      const v = st.queue[st.currentIndex]
      const id = ytIdOf(v)
      if (!v || !id || id === m.id) return m
      return { id, title: v.title, channelTitle: v.channelTitle, startTime: 0 }
    })
  }, [currentId])
  const [shareNotice, setShareNotice] = useState(false)
  const shareCurrent = useCallback(async () => {
    const v = useMusicStore.getState().queue[useMusicStore.getState().currentIndex]
    if (!v) return
    const url = await trackShareUrl(v)
    const text = `Escucha "${v.title}" en ${appBrand()}`
    try {
      if (navigator.share) await navigator.share({ title: v.title, text, url })
      else {
        await navigator.clipboard.writeText(`${text}\n${url}`)
        setShareNotice(true)
        setTimeout(() => setShareNotice(false), 2000)
      }
    } catch {}
  }, [])

  // App de Android: notificación con controles y pantalla bloqueada
  useEffect(() => {
    if (!isNativeApp()) return
    const send = () => {
      const time = (window as unknown as { __cpnTime?: () => { t: number; d: number } }).__cpnTime?.()
      // Radio con la canción que suena: esa canción (con su carátula) y la emisora (igual que el teléfono)
      const rn = useRadioNow.getState()
      const radioSong = isLive && currentVideo && rn.station === currentVideo.id && rn.song ? rn : null
      reportMediaState({
        title: radioSong ? radioSong.song : isLive && currentVideo ? currentVideo.title : currentVideo ? currentVideo.title.replace(/^[^-–]+[-–]\s*/, '') || currentVideo.title : '',
        artist: radioSong ? radioSong.artist || currentVideo?.title || '' : currentVideo?.channelTitle || '',
        // Álbum (la radio del auto lo muestra; sin él decía «Unavailable»)
        album: radioSong ? currentVideo?.title : (currentVideo as { album?: string } | null)?.album || undefined,
        artwork: radioSong?.art || (currentVideo?.thumbnail?.startsWith('http') ? currentVideo.thumbnail : undefined),
        playing: isPlaying,
        visible: isVisible && !!currentVideo,
        // Radios en vivo: sin barra de avance
        position: isLive ? undefined : time?.t,
        duration: isLive ? undefined : time?.d,
        liked: isCurrentSaved,
        // Sin cuenta (modo limitado): el teléfono no puede seguir solo (widget, audífonos o
        // notificación con la app cerrada)
        id: isLimited() ? '' : currentVideo?.id ?? '',
        yt: isLimited() || !currentVideo ? '' : ytIdOf(currentVideo) ?? '',
        upcoming: isLimited() ? [] : upcomingForPhone(),
      })
    }
    send()
    // El teléfono pide el estado (al apagar su reproductor: el widget y la notificación muestran
    // al instante lo que suena en la página)
    ;(window as unknown as { __cpnReportState?: () => void }).__cpnReportState = send
    // La notificación avanza sola; se corrige cada tanto (y al cargar la duración de la canción)
    const t1 = setTimeout(send, 1500)
    const iv = isPlaying ? setInterval(send, 15000) : undefined
    const el = playerRef.current as unknown as HTMLMediaElement | null
    el?.addEventListener?.('seeked', send)
    el?.addEventListener?.('durationchange', send)
    return () => {
      clearTimeout(t1)
      if (iv) clearInterval(iv)
      el?.removeEventListener?.('seeked', send)
      el?.removeEventListener?.('durationchange', send)
    }
  }, [currentVideo, isPlaying, isVisible, isLive, isCurrentSaved, audioUrl, radioLabel, radioNow.art])
  useEffect(() => {
    if (!isNativeApp()) return
    // La app se abrió mientras sonaba el reproductor del teléfono (app dormida): la página sigue con
    // ESA canción y en ese segundo. Si la canción no está en la lista de la página, se agrega
    // después de la actual (antes se quedaba en la anterior, la que ya había terminado, y la
    // ponía en el segundo de la otra)
    const resumeFromPhone = (t: { id: string; ms: number; playing: boolean; title?: string; artist?: string; artwork?: string; silent?: boolean }) => {
      // Con el reproductor del teléfono nuevo, el antiguo no puede seguir sonando por su lado (los
      // botones movían el nuevo, mudo, y lo que sonaba no cambiaba): se apaga ya y la canción sigue
      // en el nuevo desde su segundo
      if (nativePlayerOn()) {
        let ms = -1
        try {
          ms = Number((getNative() as unknown as { takeOver?: () => number } | null)?.takeOver?.() ?? -1)
        } catch {}
        t = { ...t, silent: false, ms: ms > 0 ? ms : t.ms }
      }
      const st = useMusicStore.getState()
      const bare = t.id.replace(/^yta-/, '')
      posGenRef.current++
      // Lo que sigue es otra canción (la del teléfono): no se «retoma la pausa» de la anterior
      pausedAtRef.current = 0
      pausedSrcRef.current = ''
      // La canción de la lista que es la del teléfono (también las que guardan su video de YouTube
      // aparte, como las de álbumes: antes no se reconocían)
      const same = (v: { id: string; audioUrl?: string; description?: string } | undefined) => !!v && (v.id.replace(/^yta-/, '') === bare || ytIdOf(v) === bare)
      const st0 = st.queue[st.currentIndex]
      const hit = same(st0) ? st0 : st.queue.find((v) => same(v))
      // (con el id con que la página la conoce: así se reconoce cuando ya está cargada)
      const key = hit ? hit.id.replace(/^yta-/, '') : bare
      const token = { id: key, until: Date.now() + 20000, t0: -1 }
      if (t.silent && t.playing) {
        silentRef.current = token
        const el0 = playerRef.current as unknown as HTMLMediaElement | null
        if (el0) el0.volume = 0
        // No logró sonar en 20 s: sigue el teléfono (la página se pausa y recupera su volumen)
        setTimeout(() => {
          if (silentRef.current !== token) return
          silentRef.current = null
          const el = playerRef.current as unknown as HTMLMediaElement | null
          const s2 = useMusicStore.getState()
          s2.setIsPlaying(false)
          if (el) el.volume = s2.isMuted ? 0 : s2.volume
        }, 20000)
      }
      const sec = Math.max(0, (Number(t.ms) || 0) / 1000)
      const at = sec > 1 ? sec : undefined
      const cur = st.queue[st.currentIndex]
      if (cur && same(cur)) {
        const el = playerRef.current as unknown as HTMLMediaElement | null
        try {
          if (el && at) el.currentTime = at
        } catch {}
        st.setIsPlaying(t.playing)
        return
      }
      // Otra canción: la que tenga cargada el reproductor se detiene y se descarga YA (así nunca
      // puede volver a sonar una canción vieja mientras carga la del teléfono)
      const old = playerRef.current as unknown as HTMLMediaElement | null
      if (old) {
        try {
          old.pause()
          old.removeAttribute('src')
          old.load()
        } catch {}
        if (t.silent && t.playing) old.volume = 0
      }
      srcIdRef.current = null
      let idx = st.queue.findIndex((v, i) => i > st.currentIndex && same(v))
      if (idx < 0) idx = st.queue.findIndex((v) => same(v))
      let queue = st.queue
      if (idx < 0) {
        if (!t.title) {
          // Sin datos de la canción (app antigua): no se toca lo que suena
          st.setIsPlaying(t.playing)
          return
        }
        const song = {
          id: t.id,
          title: t.artist ? `${t.artist} - ${t.title}` : t.title,
          channelTitle: t.artist || '',
          thumbnail: t.artwork || `https://i.ytimg.com/vi/${bare}/hqdefault.jpg`,
          publishedAt: '',
          description: '',
        }
        queue = [...queue.slice(0, st.currentIndex + 1), song, ...queue.slice(st.currentIndex + 1)]
        idx = st.currentIndex + 1
      }
      // Empieza en el segundo en que iba el teléfono (startAt: segundos)
      queue = queue.map((v, i) => (i === idx ? { ...v, startAt: at } : v))
      useMusicStore.setState({ queue })
      useMusicStore.getState().playIndex(idx)
      useMusicStore.setState({ isPlaying: t.playing })
    }
    // (v2: sabe hacer el paso en silencio)
    ;(window as unknown as { __cpnResume?: unknown }).__cpnResume = Object.assign(resumeFromPhone, { v: 2 })
    ;(window as unknown as { __cpnNativeAction?: (a: string) => void }).__cpnNativeAction = (a: string) => {
      // Un salto pedido a propósito (notificación, reloj, audífonos) no se «corrige»
      if (a !== 'play' && a !== 'pause') takeGuardRef.current = null
      const st = useMusicStore.getState()
      if (a === 'play') {
        window.dispatchEvent(new Event(USER_PLAY_EVENT))
        st.setIsPlaying(true)
        // Play desde la notificación o el widget tras un rato sin usar el teléfono: la dirección
        // del audio pudo vencer (YouTube las da por unas horas) y no arrancaba. Si a los 3 s no
        // avanza, se vuelve a pedir el audio desde el mismo segundo.
        const el0 = playerRef.current as unknown as HTMLMediaElement | null
        const t0 = el0?.currentTime ?? 0
        const id0 = st.queue[st.currentIndex]?.id
        const src0 = (el0?.currentSrc || '').replace(/\?.*$/, '')
        const gen0 = posGenRef.current
        setTimeout(() => {
          const el = playerRef.current as unknown as HTMLMediaElement | null
          if (!useMusicStore.getState().isPlaying || !el) return
          // Entretanto la canción pasó desde el teléfono (o la maneja el reproductor del teléfono):
          // este respaldo tenía un segundo viejo
          if (gen0 !== posGenRef.current || silentRef.current || nativePlayerOn()) return
          // Entretanto cambió la canción (al abrir la app sigue la del teléfono, o se pasó a otra):
          // este respaldo era para la anterior. Antes se aplicaba igual y llevaba la canción nueva
          // al segundo de la anterior (si era más corta, terminaba y pasaba a la siguiente)
          const s2 = useMusicStore.getState()
          if (s2.queue[s2.currentIndex]?.id !== id0 || (el.currentSrc || '').replace(/\?.*$/, '') !== src0) return
          // Música en la TV: el teléfono no vuelve a sonar por la notificación
          if (castKind() === 'music' && useCastStore.getState().device) return
          if (!el.paused && el.currentTime > t0 + 0.5) return
          if (!useAudioRef.current) {
            // Sonaba por YouTube (que no suena con la app en segundo plano): se pasa al audio propio
            window.dispatchEvent(new Event(PIP_EVENT))
            return
          }
          const at = el.currentTime || t0
          try {
            const src = el.currentSrc || el.src
            if (/^http:\/\/127\.0\.0\.1:\d+\/yt\//.test(src)) el.src = src.replace(/\?.*$/, '') + '?r=1'
            else el.load()
            const seek = () => {
              el.removeEventListener('loadedmetadata', seek)
              try {
                if (at > 1) el.currentTime = at
              } catch {}
            }
            el.addEventListener('loadedmetadata', seek)
            el.play()?.catch?.(() => {})
          } catch {}
        }, 3000)
      } else if (a.startsWith('resume:')) {
        // (Apps antiguas: resume:ID:ms:sonando)
        const [, id, msS, on] = a.split(':')
        resumeFromPhone({ id, ms: Number(msS), playing: on === '1' })
      } else if (a === 'pause') st.setIsPlaying(false)
      else if (a === 'next') st.playNext()
      else if (a === 'prev') st.playPrev()
      else if (a === 'route') window.dispatchEvent(new Event('cpn-audio-route'))
      else if (a === 'like') {
        // ♥ desde la notificación o el widget: igual que el corazón de la barra
        const v = st.queue[st.currentIndex]
        if (!v) return
        if (v.streamUrl) useLiveStore.getState().toggleFavoriteRadio(v)
        else st.toggleSaved(v)
      } else if (a.startsWith('seek:')) {
        // Barra de avance de la notificación (milisegundos)
        const ms = Number(a.slice(5))
        const el = playerRef.current as unknown as HTMLMediaElement | null
        if (el && isFinite(ms) && isFinite(el.duration) && el.duration > 0) el.currentTime = Math.min(ms / 1000, el.duration - 0.5)
      }
    }
  }, [])

  // ===== Transmitir la música o la radio a la TV (app de Android, Chromecast) =====
  const castDevice = useCastStore((s) => s.device)
  const castingMusic = !!castDevice && castKind() === 'music'
  const castingMusicRef = useRef(false)
  castingMusicRef.current = castingMusic
  // Qué se manda a la TV: audio (canción) o video; se recuerda para los cambios de canción
  const castAsVideoRef = useRef(false)
  // Lo que eligió la persona (Canción o Video): vale para TODAS las que siguen. Si un video no llega
  // a la TV, ese tema va como canción, pero el siguiente vuelve a ir como video
  const castPreferVideoRef = useRef(false)
  // Lo que se ve en el botón Canción / Video mientras se transmite (antes quedaba en «Canción»)
  const [castVideoOn, setCastVideoOn] = useState(false)
  // ===== Sin cuenta (modo limitado) =====
  // Tope diario de canciones: al pasarlo, se detiene y pide crear la cuenta
  useEffect(() => {
    if (!currentId || !isPlaying || countPlay(currentId)) return
    setIsPlaying(false)
    document.querySelectorAll('audio,video').forEach((a) => (a as HTMLMediaElement).pause())
    askAccount(`seguir escuchando hoy: sin cuenta son ${LIMITS.songsPerDay} canciones al día`)
  }, [currentId, isPlaying]) // eslint-disable-line react-hooks/exhaustive-deps
  // App: sin cuenta no suena con la pantalla bloqueada ni fuera de la app
  useEffect(() => {
    if (!isNativeApp()) return
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || !isLimited() || !useMusicStore.getState().isPlaying) return
      useMusicStore.getState().setIsPlaying(false)
      document.querySelectorAll('audio,video').forEach((a) => (a as HTMLMediaElement).pause())
      try {
        localStorage.setItem('cpn-gate-bg', '1')
      } catch {}
    }
    const onShow = () => {
      if (document.visibilityState !== 'visible') return
      try {
        if (localStorage.getItem('cpn-gate-bg') !== '1') return
        localStorage.removeItem('cpn-gate-bg')
      } catch {
        return
      }
      askAccount('seguir escuchando con la pantalla bloqueada o fuera de la app')
    }
    // (en captura: antes que el traspaso al reproductor del teléfono)
    document.addEventListener('visibilitychange', onHide, true)
    document.addEventListener('visibilitychange', onShow)
    return () => {
      document.removeEventListener('visibilitychange', onHide, true)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [])
  // Video que ya se reintentó en la TV (al primer error se vuelve a intentar como video)
  const castRetriedRef = useRef<string | null>(null)
  const castTrack = useCallback((position = 0, asVideo = castPreferVideoRef.current, remember = true) => {
    const st = useMusicStore.getState()
    const v = st.queue[st.currentIndex]
    if (!v) return
    castAsVideoRef.current = asVideo
    setCastVideoOn(asVideo)
    if (remember) castPreferVideoRef.current = asVideo
    // La barra empieza de cero con el tema nuevo (no con la posición del anterior)
    tvSync.pos = 0
    tvSync.dur = 0
    // El teléfono se calla al empezar a transmitir (el sonido sale solo por la TV)
    document.querySelectorAll('audio,video').forEach((a) => (a as HTMLMediaElement).pause())
    inlineCtlRef.current?.('pauseVideo')
    const yt = ytIdOf(v)
    const base = { title: v.title.replace(/^.+?\s[-–—]\s/, ''), subtitle: v.channelTitle, image: v.thumbnail, position, kind: 'music' as const }
    if (v.streamUrl) nativeCast({ ...base, url: v.streamUrl, live: true })
    else if (v.audioUrl && !/^\/api\/stream\?id=/.test(v.audioUrl)) nativeCast({ ...base, url: v.audioUrl })
    else if (yt) nativeCast({ ...base, yt, video: asVideo || !!v.isVideo })
    // (el teléfono sigue sonando hasta que la TV se conecta: si se cancela, no se corta la música)
  }, [])
  const tvState = useCastStore((s) => s.tvState)
  // Si el video no empieza en la TV en 30 s (o la TV avisa error), la TV sigue con la música (no se
  // queda cargando)
  useEffect(() => {
    if (!castingMusic || (tvState !== 'loading' && tvState !== 'error') || !castAsVideoRef.current) return
    const id = window.setTimeout(() => {
      const st = useCastStore.getState().tvState
      if ((st !== 'loading' && st !== 'error') || !castAsVideoRef.current) return
      // Primer error de este video: se intenta de nuevo como video (a veces el teléfono aún lo
      // estaba preparando); recién al segundo, la música
      const ms = useMusicStore.getState()
      const cid = ms.queue[ms.currentIndex]?.id ?? ''
      if (castRetriedRef.current !== cid) {
        castRetriedRef.current = cid
        castTrack(tvSyncPos(), true, false)
        return
      }
      castAsVideoRef.current = false
      // (solo este tema: la elección de ver videos se mantiene para los que siguen)
      castTrack(tvSyncPos(), false, false)
      setTvNotice('El video no llegó a la TV: sigue la música')
      window.setTimeout(() => setTvNotice(null), 6000)
    }, tvState === 'error' ? 1500 : 45000)
    return () => window.clearTimeout(id)
  }, [castingMusic, tvState, castTrack])
  // Viendo videos en la TV: mientras suena uno, el teléfono deja listo el video del siguiente (así
  // al cambiar de canción la TV no se queda esperando y no termina pasando a solo audio)
  useEffect(() => {
    if (!castingMusic || tvState !== 'playing' || !castPreferVideoRef.current) return
    const st = useMusicStore.getState()
    const next = ytIdOf(st.queue[st.currentIndex + 1])
    const base = getNative()?.audioBase?.()
    if (!next || !base) return
    const t = window.setTimeout(() => fetch(`${base}/d/${next}.mpd`, { cache: 'no-store' }).catch(() => {}), 4000)
    return () => window.clearTimeout(t)
  }, [castingMusic, tvState, currentId])

  // Elegir dónde transmitir: Chromecast / Google TV (la TV reproduce sola) o duplicar la pantalla
  const [canCast, setCanCast] = useState(false)
  useEffect(() => setCanCast(nativeCastAvailable() || canOpenMirroring()), [])
  const [tvPicker, setTvPicker] = useState(false)
  // Botón «Transmitir» de la pantalla completa del video (SyncedVideo): abre la lista de TVs
  useEffect(() => {
    const on = () => canCast && !gateBlocks('transmitir a la TV') && setTvPicker(true)
    window.addEventListener('cpn-open-cast', on)
    return () => window.removeEventListener('cpn-open-cast', on)
  }, [canCast])
  // ===== Precarga de la imagen de los videos (como el audio) =====
  // - Siempre: la imagen liviana de la canción que suena
  // - Reproductor abierto: la imagen de la canción que suena (al tocar «Video» aparece al instante)
  // - Viendo un video: la imagen del siguiente (pasa al siguiente video sin esperar)
  useEffect(() => {
    if (!isNativeApp() || !currentId) return
    const h = phoneVideoHeight(getVideoQuality())
    const st = useMusicStore.getState()
    const cur = st.queue[st.currentIndex]
    const next = st.queue[st.currentIndex + 1]
    const t = window.setTimeout(() => {
      const curYt = cur && !cur.streamUrl && !cur.audioUrl ? ytIdOf(cur) : null
      // La imagen liviana (arranque rápido del video) se deja lista siempre, aunque el reproductor
      // esté cerrado: al tocar «Video» a mitad de canción aparece al instante
      if (curYt && h > 360) nativePrefetchVideo(curYt, 360)
      if ((isFullOpen || inline) && curYt) window.setTimeout(() => nativePrefetchVideo(curYt, h), h > 360 ? 1500 : 0)
      const nextYt = next && !next.streamUrl && !next.audioUrl ? ytIdOf(next) : null
      if (inline && nextYt) window.setTimeout(() => nativePrefetchVideo(nextYt, h), 4000)
    }, 1500)
    return () => window.clearTimeout(t)
  }, [currentId, isFullOpen, !!inline]) // eslint-disable-line react-hooks/exhaustive-deps

  // Video flotante agrandado (diseño Spotify acostado)
  const [floatBig, setFloatBig] = useState(false)
  // (el menú del diseño Spotify acostado se compacta mientras el video flota)
  useEffect(() => {
    document.documentElement.toggleAttribute('data-float', inline?.place === 'float')
    return () => document.documentElement.removeAttribute('data-float')
  }, [inline?.place])
  const watchingVideoRef = useRef<() => boolean>(() => false)
  watchingVideoRef.current = () => !!inlineRef.current || (asVideo && !useAudio)
  const [tvNotice, setTvNotice] = useState<string | null>(null)
  const tvAskedRef = useRef(0)
  useEffect(() => {
    if (tvState !== 'error' || Date.now() - tvAskedRef.current > 120000) return
    setTvNotice('No se pudo transmitir: revisa que la TV esté encendida y en el mismo Wi-Fi')
    const t = setTimeout(() => setTvNotice(null), 5000)
    return () => clearTimeout(t)
  }, [tvState])
  const castToTv = useCallback(() => {
    setTvPicker(false)
    if (gateBlocks('transmitir a la TV')) return
    tvAskedRef.current = Date.now()
    castedIdRef.current = useMusicStore.getState().queue[useMusicStore.getState().currentIndex]?.id ?? null
    const el = playerRef.current as unknown as HTMLMediaElement | null
    const live = !!useMusicStore.getState().queue[useMusicStore.getState().currentIndex]?.streamUrl
    // Si se está viendo el video (en el reproductor, la ventana flotante o el video de YouTube), a la
    // TV va el video. (Antes se leía un valor guardado de cuando se abrió la app: casi siempre
    // «canción», y el video que se estaba viendo llegaba a la TV solo como audio)
    castTrack(el && isFinite(el.currentTime) && !live ? el.currentTime : 0, watchingVideoRef.current())
  }, [castTrack])
  // En la TV: al cambiar de canción, la TV pone la nueva; al terminar en la TV, sigue la cola
  const castedIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (!castingMusic || !currentId) return
    if (castedIdRef.current === null) castedIdRef.current = currentId
    if (castedIdRef.current === currentId) return
    castedIdRef.current = currentId
    // La siguiente va como eligió la persona (video si estaba viendo videos)
    castTrack(0, castPreferVideoRef.current, false)
  }, [castingMusic, currentId, castTrack])
  useEffect(() => {
    if (!castingMusic) castedIdRef.current = null
  }, [castingMusic])
  // Un video de otra sección pasa a la TV como parte de la música (o cambia canción ↔ video)
  useEffect(() => {
    const take = (e: Event) => {
      const d = (e as CustomEvent<{ video: boolean; pos: number; reload: boolean }>).detail
      const st = useMusicStore.getState()
      castedIdRef.current = st.queue[st.currentIndex]?.id ?? null
      castAsVideoRef.current = d.video
      castPreferVideoRef.current = d.video
      if (d.reload) castTrack(d.pos, d.video)
    }
    window.addEventListener('cpn-tv-take', take)
    return () => window.removeEventListener('cpn-tv-take', take)
  }, [castTrack])
  // Se dejó de transmitir (desde el teléfono, la TV o se cortó): el teléfono sigue con la música
  // desde el segundo en que iba la TV (antes quedaba en pausa)
  useEffect(() => {
    const onStopped = () => {
      const pos = castPosition().t
      const wasPlaying = tvSync.playing !== false
      tvSync.playing = null
      tvSync.pos = 0
      castPreferVideoRef.current = false
      const el = playerRef.current as unknown as HTMLMediaElement | null
      if (!el) return
      const seek = () => {
        if (pos > 1 && isFinite(el.duration) && pos < el.duration - 1) el.currentTime = pos
      }
      if (el.readyState >= 1) seek()
      else el.addEventListener('loadedmetadata', seek, { once: true })
      if (!wasPlaying) return
      useMusicStore.getState().setIsPlaying(true)
      setTimeout(() => el.paused && el.play()?.catch?.(() => {}), 50)
    }
    window.addEventListener('cpn-cast-stopped', onStopped)
    return () => window.removeEventListener('cpn-cast-stopped', onStopped)
  }, [])
  useEffect(() => {
    const ended = () => castingMusicRef.current && useMusicStore.getState().playNext()
    window.addEventListener('cpn-cast-ended', ended)
    return () => window.removeEventListener('cpn-cast-ended', ended)
  }, [])
  // Con la música en la TV el teléfono no suena: cualquier audio o video que intente empezar aquí se pausa
  useEffect(() => {
    const stopLocal = (e: Event) => {
      if (castKind() !== null && useCastStore.getState().device) (e.target as HTMLMediaElement).pause?.()
    }
    document.addEventListener('play', stopLocal, true)
    return () => document.removeEventListener('play', stopLocal, true)
  }, [])
  // Con la música en la TV el teléfono no suena: el play y la pausa van a la TV, solo si los pide el
  // usuario (lo que reporta la TV ya no vuelve a mandar una orden: así no se alterna solo)
  useEffect(() => {
    if (!castingMusic || tvSync.playing === isPlaying) return
    tvSync.playing = isPlaying
    nativeCastControl(isPlaying ? 'play' : 'pause')
  }, [castingMusic, isPlaying])
  // Con la música en la TV la barra avanza con la posición de la TV (segundos y barra)
  useEffect(() => {
    if (!castingMusic) return
    const iv = window.setInterval(() => {
      const { t, d } = castPosition()
      if (d > 0) {
        setPlayed(t / d)
        setLocalPlayed(t / d)
        setDuration(d)
        setLocalDuration(d)
      }
    }, 500)
    return () => window.clearInterval(iv)
  }, [castingMusic, setPlayed, setDuration])

  // ¿La canción tiene video de YouTube? (no radios, archivos ni canciones aún sin buscar)
  // Como en Spotify: canción o video. También las convertidas a audio o descargadas (su video sigue en YouTube)
  const canWatchVideo = !!currentVideo && !isLive && !isLocalFile && !isPending && !!videoIdOf(currentVideo)

  // Cola: se cierra deslizando hacia abajo
  // Cola abierta desde el reproductor grande: al cerrarla se vuelve a él (antes te sacaba)
  const closeQueue = () => {
    if (useMusicStore.getState().isQueueOpen) toggleQueue()
    if (queueFromFullRef.current) {
      queueFromFullRef.current = false
      setTimeout(openFull, 200)
    }
  }
  const queueSwipe = useSwipeDown(closeQueue)
  const barSwipeRef = useRef<{ x: number; y: number } | null>(null)
  // Tocar la barra con un video en la TV: se abre la ventana de videos (lo que va en la TV, su
  // tiempo y los que siguen); con canción, el reproductor grande
  const openFromBar = () => {
    const st = useMusicStore.getState()
    const v = st.queue[st.currentIndex]
    const id = ytIdOf(v)
    if (castingMusicRef.current && castAsVideoRef.current && v && id) {
      setVideoModal({ id, title: v.title, channelTitle: v.channelTitle, startTime: tvSyncPos() })
      return
    }
    openFull()
  }
  // Los temas que siguen en la cola (se muestran bajo el video)
  const queueForVideo = useMusicStore((st) => st.queue)
  const indexForVideo = useMusicStore((st) => st.currentIndex)
  const upNextVideos = useMemo(
    () => queueForVideo.slice(indexForVideo, indexForVideo + 21).map((t) => ({ id: t.id, title: t.title, channel: t.channelTitle })),
    [queueForVideo, indexForVideo]
  )
  if (!isBarShown) return null

  const progressPercent = isLive ? 100 : localPlayed * 100
  // Siguiente sigue disponible en la última si se repite todo o la radio traerá más
  const isLastInQueue =
    currentIndex >= queue.length - 1 && useMusicStore.getState().repeatMode !== 'all' && !(radioEnabled && !isLive)

  const playerProps = {
    ref: playerRef,
    src: youtubeUrl,
    playing: isPlaying,
    volume: isMuted ? 0 : volume,
    onTimeUpdate: handleTimeUpdate,
    onDurationChange: handleDurationChange,
    onLoadedMetadata: handleLoadedMetadata,
    onEnded: handleEnded,
    onPlay: handlePlay,
    onPause: handlePause,
    // Video que YouTube no deja reproducir aquí (p. ej. inserción desactivada): saltar
    onError: () => currentVideo && tryAlternativeOrSkip(currentVideo.id),
    width: '100%',
    height: '100%',
    config: {
      youtube: {
        rel: 0,
        iv_load_policy: 3,
        playsinline: 1,
        hl: 'es',
        disablekb: 0,
        // Hint YouTube to pick a high-definition stream (audio bitrate improves alongside video quality on YT)
        vq: 'hd720',
        hd: 1,
      },
    },
  }

  // Lo que hace el video del reproductor (en el reproductor o flotando): mismo comportamiento
  const inlineHandlers = {
    onPlaying: () => {
          // El video ya suena (parejo con la canción): la canción queda en pausa y el reproductor
          // sigue «sonando» (su play/pausa controla el video)
          videoOwnsRef.current = true
          // La canción NO se pausa: sigue sonando en silencio, pareja con el video. Al bloquear el
          // teléfono o volver a «Canción» solo se le sube el volumen (antes arrancaba de nuevo y
          // se notaba un corte)
          const el = playerRef.current as unknown as HTMLMediaElement | null
          if (el) {
            el.muted = true
            if (el.paused && useAudioRef.current) el.play()?.catch?.(() => {})
          }
          // Web: su audio queda guardado en el dispositivo (al bloquear sigue sin esperar internet)
          if (!isNativeApp() && inlineRef.current) cacheYtAudio(inlineRef.current.id)
          if (!useMusicStore.getState().isPlaying) useMusicStore.getState().setIsPlaying(true)
    },
    onState: (playing: boolean) => {
          if (!videoOwnsRef.current) return
          if (playing) {
            if (!useMusicStore.getState().isPlaying) useMusicStore.getState().setIsPlaying(true)
            return
          }
          // ¿Lo pausó el usuario o el teléfono al bloquear/salir? (el teléfono pausa el video un
          // instante antes de avisar): se espera; si la app quedó oculta, la canción sigue sola
          setTimeout(() => {
            if (document.visibilityState === 'hidden' || appHidden()) return
            if (videoOwnsRef.current && useMusicStore.getState().isPlaying) useMusicStore.getState().setIsPlaying(false)
          }, 900)
        },
    syncTo: () => {
          const el = playerRef.current as unknown as HTMLMediaElement | null
          return el && !el.paused && isFinite(el.currentTime) ? el.currentTime : inlineTimeRef.current
    },
    onUnavailable: () => {
          // YouTube no deja ver este video aquí: la canción sigue (o vuelve a sonar) desde el
          // segundo en que iba, sin saltarla; la próxima canción vuelve a mostrar su video
          const el = playerRef.current as unknown as HTMLMediaElement | null
          if (!el) return
          if (videoOwnsRef.current) {
            videoOwnsRef.current = false
            const at = inlineTimeRef.current
            if (at > 0 && isFinite(el.duration) && el.duration > 0) el.currentTime = Math.min(at, el.duration - 1)
          }
          el.muted = false
          if (useMusicStore.getState().isPlaying && el.paused) el.play()?.catch?.(() => {})
    },
    onEnded: () => {
          // Terminó el video: sigue la próxima canción con su video (o solo audio si no tiene)
          const st = useMusicStore.getState()
          if (st.currentIndex >= st.queue.length - 1) return backToSong(0)
          videoOwnsRef.current = false
          st.playNext()
    },
  }

  const iconBtn = 'p-2 sm:p-1.5 transition-colors'

  return (
    <>
      {videoModal && (
        <YoutubePlayer
          noDelegate
          key={videoModal.id}
          onTrackChange={followVideo}
          onNext={() => {
            // Terminó el video: sigue la próxima canción (con su video si tiene; si no, solo audio)
            const st = useMusicStore.getState()
            if (st.currentIndex >= st.queue.length - 1) return setVideoModal(null)
            st.playNext()
            followVideo(0)
          }}
          videoId={videoModal.id}
          title={videoModal.title}
          channelTitle={videoModal.channelTitle}
          startTime={videoModal.startTime}
          list={upNextVideos}
          onPick={(v) => {
            // Elegir otro tema de la cola: suena con su video
            const st = useMusicStore.getState()
            if (st.queue[st.currentIndex]?.id === v.id) return
            const i = st.queue.findIndex((t, k) => k > st.currentIndex && t.id === v.id)
            const at = i >= 0 ? i : st.queue.findIndex((t) => t.id === v.id)
            if (at < 0) return
            st.playIndex(at)
            followVideo(0)
          }}
          onClose={(t) => {
            // Agrandado desde el reproductor: al cerrar vuelve al video en el reproductor
            if (expandedFromInlineRef.current) {
              expandedFromInlineRef.current = false
              setVideoModal(null)
              setInline({ id: videoModal.id, start: t && t > 0 ? t : openedAtRef.current })
              return
            }
            closeVideo(t)
          }}
          onSong={(t) => {
            expandedFromInlineRef.current = false
            closeVideo(t)
          }}
          songToggle
        />
      )}
      {/* Reserva el alto del reproductor para que no tape el contenido ni el footer */}
      <div aria-hidden style={{ height: barHeight }} />

      <NowPlayingSheet
        open={isFullOpen}
        onClose={closeFull}
        onNavigate={leaveFullTo}
        onOpenQueue={() => {
          closeFull()
          queueFromFullRef.current = true
          if (!useMusicStore.getState().isQueueOpen) toggleQueue()
        }}
        onWatchVideo={canWatchVideo ? (castingMusic ? () => !castVideoOn && castTrack(tvSyncPos(), true) : showInline) : undefined}
        inline={isFullOpen && inline?.place !== 'float' ? inline : null}
        onInlineNativeFail={nativeVideoFailed}
        onInlineFloat={() => {
          // A la ventana flotante: se cierra el reproductor y el video sigue flotando sobre la app
          moveInline('float')
          closeFull()
        }}
        inlineTimeRef={inlineTimeRef}
        onInlinePlaying={inlineHandlers.onPlaying}
        onInlineState={inlineHandlers.onState}
        inlineControlRef={inlineCtlRef}
        inlineSyncTo={inlineHandlers.syncTo}
        onInlineEnded={inlineHandlers.onEnded}
        onInlineUnavailable={inlineHandlers.onUnavailable}
        onInlineExpand={() => {
          const cur = inlineRef.current
          if (!cur) return
          const st = useMusicStore.getState()
          const v = st.queue[st.currentIndex]
          expandedFromInlineRef.current = true
          videoOwnsRef.current = false
          // La pantalla grande sigue el video desde el mismo segundo (la canción queda en pausa)
          useMusicStore.getState().setIsPlaying(false)
          setInline(null)
          setVideoModal({ id: cur.id, title: v?.title ?? '', channelTitle: v?.channelTitle ?? '', startTime: inlineTimeRef.current })
        }}
        onCast={canCast && currentVideo ? () => !gateBlocks('transmitir a la TV') && setTvPicker(true) : undefined}
        castDevice={castingMusic ? castDevice : null}
        onCastStop={() => {
          nativeCastStop()
          setIsPlaying(true)
        }}
        videoOn={castingMusic ? castVideoOn : asVideo && !useAudio}
        onSongOnly={() => {
          // «Canción» es una elección que se respeta: se apaga «Ver siempre el video» (las que
          // siguen también van como canción) y, si se veía el video, sigue solo el audio desde el
          // mismo segundo. Para ver un video: «Video».
          if (getAlwaysVideo()) setAlwaysVideo(false)
          // Transmitiendo: «Canción» manda solo el audio a la TV
          if (castingMusic) return castTrack(tvSyncPos(), false)
          if (inlineRef.current) return backToSong()
          if (!(asVideo && !useAudio)) return
          const st = useMusicStore.getState()
          pendingSeekRef.current = localPlayedRef.current
          useMusicStore.setState({ queue: st.queue.map((x, i) => (i === st.currentIndex ? { ...x, forceAudio: true } : x)) })
          setIsExpanded(false)
        }}
        onSwitchMode={(toAudio) => {
          if (toAudio) {
            switchMode(true)
          } else {
            closeFull()
            switchMode(false)
            setIsExpanded(true)
          }
        }}
        isAudioLoading={isAudioLoading}
        played={localPlayed}
        duration={localDuration}
        onSeek={seekFraction}
      />

      {/* ===== Elegir la TV ===== */}
      {tvPicker && (
        <div className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Transmitir a la TV">
          <button className="absolute inset-0 bg-black/60" onClick={() => setTvPicker(false)} aria-label="Cancelar" />
          <div className="relative w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-surface-1 border border-white/10 p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
            <p className="text-white font-bold px-1">Transmitir a la TV</p>
            <p className="text-slate-500 text-xs px-1 mt-0.5 mb-3 truncate">{currentVideo?.title}</p>
            {castingMusic ? (
              <div className="flex items-center gap-3 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 px-4 py-3">
                <Cast className="w-5 h-5 text-emerald-300 shrink-0" />
                <span className="min-w-0 flex-1 text-emerald-200 text-sm font-semibold truncate">Sonando en {castDevice}</span>
                <button
                  onClick={() => {
                    setTvPicker(false)
                    nativeCastStop()
                    setIsPlaying(true)
                  }}
                  className="shrink-0 text-xs font-bold text-white bg-white/10 rounded-full px-3 py-1.5"
                >
                  Detener
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {nativeCastAvailable() && (
                  <button onClick={castToTv} className="flex items-center gap-3 rounded-2xl bg-surface-2/70 border border-white/8 hover:border-violet-400/40 px-4 py-3 text-left">
                    <Cast className="w-5 h-5 text-violet-300 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-white text-sm font-semibold">Chromecast o Google TV</span>
                      <span className="block text-slate-500 text-xs">La TV reproduce sola; el teléfono queda libre</span>
                    </span>
                  </button>
                )}
                {canOpenMirroring() && (
                  <button
                    onClick={() => {
                      setTvPicker(false)
                      openMirroring()
                    }}
                    className="flex items-center gap-3 rounded-2xl bg-surface-2/70 border border-white/8 hover:border-violet-400/40 px-4 py-3 text-left"
                  >
                    <MonitorSmartphone className="w-5 h-5 text-sky-300 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-white text-sm font-semibold">Otro televisor</span>
                      <span className="block text-slate-500 text-xs">Smart TV sin Chromecast: duplicar la pantalla (Smart View, Transmitir)</span>
                    </span>
                  </button>
                )}
              </div>
            )}
            <button onClick={() => setTvPicker(false)} className="mt-2 w-full py-2.5 text-slate-400 text-sm">Cancelar</button>
          </div>
        </div>
      )}

      {/* ===== PLAYER BAR ===== */}
      {/* Con el control remoto activo (suena en otro dispositivo) la barra local se oculta: sigue
          montada para no cortar nada, y vuelve al tocar «Escuchar aquí» o cerrar el control remoto */}
      <div ref={barRef} data-player-dock="" className={`fixed bottom-14 sm:bottom-0 left-0 right-0 z-[80] select-none flex flex-col ${remoteMode && !isPlaying ? 'opacity-0 pointer-events-none' : ''}`}>
        {/* Ventana flotante con el video (sobre la app; al cerrarla la música sigue) */}
        {inline?.place === 'float' && (
          <div
            data-cpn-video={isPlaying ? 'playing' : 'paused'}
            data-float-video=""
            data-big={floatBig ? '' : undefined}
            className="absolute right-2 bottom-[calc(100%+12px)] z-10 w-[62vw] max-w-[360px] aspect-video rounded-xl overflow-hidden border border-white/15 shadow-[0_12px_40px_rgba(0,0,0,0.6)] bg-black"
          >
            {/* Diseño Spotify acostado: el video flota sobre el menú; este botón lo agranda o achica */}
            <button
              onClick={() => setFloatBig((b) => !b)}
              className="hidden [html[data-land=spotify]_&]:flex absolute left-2 top-2 z-30 w-9 h-9 rounded-full bg-black/60 text-white items-center justify-center"
              aria-label={floatBig ? 'Achicar el video' : 'Agrandar el video'}
            >
              {floatBig ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            {inline.native ? (
              <SyncedVideo
                key={`${inline.id}-${inline.key ?? 0}`}
                videoId={inline.id}
                onFail={nativeVideoFailed}
                onExpand={() => {
                  moveInline('sheet')
                  openFull()
                }}
                onCloseFloat={() => backToSong()}
              />
            ) : (
            <InlineVideo
              key={`${inline.id}-${inline.key ?? 0}`}
              videoId={inline.id}
              startAt={inline.start}
              timeRef={inlineTimeRef}
              controlRef={inlineCtlRef}
              onPlaying={inlineHandlers.onPlaying}
              onState={inlineHandlers.onState}
              onEnded={inlineHandlers.onEnded}
              onUnavailable={inlineHandlers.onUnavailable}
              syncTo={inlineHandlers.syncTo}
              onExpand={() => {
                // Agrandar: vuelve al reproductor grande con el video al medio
                moveInline('sheet')
                openFull()
              }}
              onCloseFloat={() => backToSong()}
            />
            )}
          </div>
        )}
        {(skipNotice || needsTap || tvNotice || offlineNotice || segNotice) && !isQueueOpen && (
          <div className="absolute bottom-full left-0 right-0 flex justify-center px-3 pb-2 pointer-events-none">
            <p className="max-w-full truncate bg-surface-2/[0.98] sm:bg-surface-2/95 sm:backdrop-blur-xl border border-white/10 text-slate-200 text-xs font-medium px-4 py-2 rounded-full shadow-lg">
              {tvNotice ?? offlineNotice ?? (needsTap ? 'Toca la pantalla para continuar la música' : skipNotice ? `No disponible, saltando: ${skipNotice}` : 'Parte sin música saltada')}
            </p>
          </div>
        )}

        {/* ===== QUEUE PANEL ===== */}
        {isQueueOpen && (
          <div style={queueSwipe.style} className="absolute bottom-full right-0 sm:right-4 sm:mb-2 w-full sm:w-80 max-h-[50vh] sm:max-h-[340px] bg-surface-1/[0.98] sm:bg-surface-1/95 sm:backdrop-blur-xl sm:backdrop-saturate-[1.8] border border-white/10 rounded-t-2xl sm:rounded-xl overflow-hidden shadow-2xl shadow-black/80 flex flex-col">
            {/* Arrastrar hacia abajo desde aquí cierra la cola */}
            <div {...queueSwipe.dragProps} className="shrink-0">
            <SheetHandle className="pb-0 pt-1.5" />
            <div className="flex items-center justify-between px-4 pb-3 pt-1 border-b border-white/10 shrink-0">
              <div className="flex items-center gap-2">
                <ListMusic className="w-4 h-4 text-violet-400" />
                <span className="text-white font-semibold text-sm">
                  Cola <span className="text-slate-500 font-normal">({queue.length})</span>
                </span>
              </div>
              <button onClick={closeQueue} className="p-1 text-slate-500 hover:text-white transition-colors" aria-label="Cerrar cola">
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
            </div>

            <div className="overflow-y-auto flex-1 overscroll-contain">
              {queue.map((video, index) => (
                <SwipeRow key={`${video.id}-${index}`} track={video} bg="bg-surface-1" queue={false} onRemove={() => removeFromQueue(index)} removeLabel="Quitar">
                <div
                  onClick={() => playIndex(index)}
                  className={`flex items-center gap-3 px-4 py-2.5 group cursor-pointer transition-colors ${
                    index === currentIndex
                      ? 'bg-violet-500/15 border-l-2 border-violet-500'
                      : 'hover:bg-white/5 border-l-2 border-transparent'
                  }`}
                >
                  <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-surface-2">
                    {video.thumbnail && (
                      <Image src={video.thumbnail} alt={video.title} fill sizes="40px" className="object-cover" unoptimized={!!video.streamUrl} />
                    )}
                    {index === currentIndex && isPlaying && (
                      <div className="absolute inset-0 bg-black/50 flex items-center justify-center gap-0.5">
                        <span className="w-0.5 h-2 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-0.5 h-3 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="w-0.5 h-1.5 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-medium truncate ${index === currentIndex ? 'text-emerald-400' : 'text-slate-200'}`}>
                      {video.title}
                    </p>
                    <p className="text-slate-600 text-xs truncate mt-0.5">{video.channelTitle}</p>
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); removeFromQueue(index) }}
                    className="p-1 text-slate-600 hover:text-red-400 sm:opacity-0 sm:group-hover:opacity-100 transition-all shrink-0"
                    aria-label="Quitar de la cola"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                </SwipeRow>
              ))}

              {queue.length === 0 && (
                <div className="flex flex-col items-center justify-center py-10 gap-2">
                  <Music className="w-8 h-8 text-slate-800" />
                  <p className="text-slate-600 text-sm">La cola está vacía</p>
                </div>
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-white/5 shrink-0 space-y-2">
              <button
                onClick={() => setRadioEnabled(!radioEnabled)}
                role="switch"
                aria-checked={radioEnabled}
                className="w-full flex items-center gap-3 text-left"
              >
                <Radio className={`w-4 h-4 shrink-0 ${radioEnabled ? 'text-violet-400' : 'text-slate-600'}`} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm text-white font-medium">Radio</span>
                  <span className="block text-[11px] text-slate-500">
                    {isRadioLoading
                      ? 'Buscando música parecida...'
                      : 'Al terminar la cola, sigue con música parecida'}
                  </span>
                </span>
                <span
                  className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${radioEnabled ? 'bg-violet-600' : 'bg-white/15'}`}
                >
                  <span
                    className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all ${radioEnabled ? 'left-[18px]' : 'left-0.5'}`}
                  />
                </span>
              </button>
              <p className="text-slate-700 text-xs flex items-center gap-1.5">
                <Plus className="w-3 h-3" />
                Toca + en cualquier tarjeta para añadir a la cola
              </p>
            </div>
          </div>
        )}

        {/* Barra de progreso. En el teléfono va debajo del reproductor, fina y sin tocarla (como en
            Spotify: así no se adelanta la canción al desplazar la página; se adelanta en la pantalla
            completa). En computador va arriba y se puede arrastrar. */}
        <div className="relative order-last sm:order-none h-0.5 sm:h-1 group sm:cursor-pointer bg-white/12">
          <div
            className="absolute inset-y-0 left-0 bg-gradient-to-r from-violet-500 to-purple-500 pointer-events-none"
            style={{ width: `${progressPercent}%` }}
          />
          <input
            type="range"
            min={0}
            max={1}
            step={0.0005}
            value={localPlayed}
            onPointerDown={handleSeekStart}
            onChange={handleSeekChange}
            onPointerUp={handleSeekEnd}
            onKeyUp={handleSeekEnd}
            disabled={isLive}
            aria-label="Progreso"
            className="hidden sm:block absolute inset-x-0 -top-2 -bottom-2 w-full opacity-0 cursor-pointer touch-none disabled:hidden"
          />
          <div
            className="hidden sm:block absolute top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full shadow-[0_0_10px_rgb(var(--acc-500)_/_0.8)] pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity"
            style={{ left: `clamp(0px, calc(${progressPercent}% - 6px), calc(100% - 12px))` }}
          />
        </div>

        <div
          onTouchStart={(e) => {
            barSwipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
          }}
          onTouchEnd={(e) => {
            // Teléfono, como YouTube Music: deslizar la barra hacia abajo la cierra
            const st = barSwipeRef.current
            barSwipeRef.current = null
            if (!st || isExpanded || floating || window.matchMedia('(min-width: 640px) and (min-height: 521px)').matches) return
            const t = e.changedTouches[0]
            const dy = t.clientY - st.y
            if (dy > 45 && Math.abs(t.clientX - st.x) < dy * 0.6) dismiss()
          }}
          data-mini-bar=""
          className="relative bg-surface-1/[0.98] sm:bg-surface-1/90 sm:backdrop-blur-xl sm:backdrop-saturate-[1.8] shadow-rim border-t border-white/10 flex flex-wrap items-center"
        >

          {/* Video — VISIBLE para que YouTube permita el audio. Se puede ampliar o poner a pantalla completa. */}
          <div
            ref={videoWrapRef}
            data-cpn-video={!useAudio && asVideo && currentVideo && !isLive ? (isPlaying ? 'playing' : 'paused') : undefined}
            className={`bg-obsidian overflow-hidden ${
              isExpanded
                ? 'relative w-full aspect-video max-h-[50vh] sm:max-h-[60vh]'
                : floating
                  ? 'absolute right-2 bottom-[calc(100%+14px)] z-10 w-[62vw] max-w-[360px] aspect-video rounded-xl border border-white/15 shadow-[0_12px_40px_rgba(0,0,0,0.6)]'
                  : 'relative shrink-0 w-[112px] h-[63px] sm:w-[142px] sm:h-[80px] lg:w-[100px] lg:h-[56px] lg:my-2 lg:ml-3 lg:rounded-md self-start sm:self-stretch lg:self-center'
            }`}
          >
            {/* Ventana de video: agrandar, compartir y bajarla a la barra (sigue sonando) */}
            {floating && (
              <div className="absolute top-0 inset-x-0 z-10 flex items-center justify-end gap-1 p-1.5 bg-gradient-to-b from-black/70 to-transparent">
                <button onClick={handleFullscreen} className="w-8 h-8 rounded-full bg-black/50 text-white flex items-center justify-center" aria-label="Pantalla completa" title="Pantalla completa">
                  <Maximize className="w-4 h-4" />
                </button>
                <button onClick={shareCurrent} className="w-8 h-8 rounded-full bg-black/50 text-white flex items-center justify-center" aria-label="Compartir video" title="Compartir">
                  <Share2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setVideoHidden(true)}
                  className="w-8 h-8 rounded-full bg-black/50 text-white flex items-center justify-center"
                  aria-label="Achicar video (sigue sonando)"
                  title="Achicar (sigue sonando)"
                >
                  <ChevronsDownUp className="w-4 h-4" />
                </button>
              </div>
            )}
            {shareNotice && floating && (
              <span className="absolute bottom-2 left-2 z-10 px-2 py-1 rounded-md bg-black/70 text-white text-xs">Enlace copiado</span>
            )}
            {useAudio ? (
              <>
                {isLive ? (
                  <LiveArtwork src={currentVideo.thumbnail} alt="" sizes="142px" imageClassName="object-contain p-2 bg-surface-2" />
                ) : (
                  currentVideo.thumbnail && <Image src={currentVideo.thumbnail} alt="" fill sizes="142px" className="object-cover" />
                )}
                <div
                  className="absolute inset-0 bg-black/30 flex items-center justify-center cursor-pointer"
                  onClick={openFromBar}
                >
                  {isAudioLoading ? (
                    <Loader2 className="w-5 h-5 text-white animate-spin" />
                  ) : (
                    <Headphones className="w-5 h-5 text-white/90 drop-shadow" />
                  )}
                </div>
                <audio
                  key={eqActive ? `eq-${eqEpoch}` : 'plain'}
                  ref={audioRefCb}
                  crossOrigin={eqActive ? 'anonymous' : undefined}
                  src={audioUrl}
                  preload="auto"
                  onTimeUpdate={handleTimeUpdate}
                  onDurationChange={handleDurationChange}
                  onLoadedMetadata={handleLoadedMetadata}
                  onEnded={handleEnded}
                  onPlay={handlePlay}
                  onPause={handlePause}
                  onError={handleAudioError}
                />
              </>
            ) : (
              <>
                <ReactPlayer {...playerProps} />
                {/* Música: si solo se pudo con YouTube, igual se muestra la portada (no el video) */}
                {!asVideo && (
                  <div className="absolute inset-0 cursor-pointer" onClick={openFromBar}>
                    {currentVideo.thumbnail && <Image src={currentVideo.thumbnail} alt="" fill sizes="142px" className="object-cover" />}
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                      <Headphones className="w-5 h-5 text-white/90 drop-shadow" />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Info + reproducción */}
          <div className="flex-1 flex items-center px-3 sm:px-5 py-1.5 sm:py-2 gap-2 sm:gap-5 min-w-0">
            <button
              type="button"
              onClick={openFromBar}
              className="min-w-0 flex-1 sm:max-w-xs text-left"
              aria-label="Abrir reproductor"
            >
              <p className="text-white text-xs sm:text-sm font-medium leading-tight line-clamp-2 sm:truncate">
                {currentVideo.title}
              </p>
              <p className="text-slate-500 text-xs truncate mt-0.5">
                {isLive && reconnecting ? (
                  <span className="text-amber-400">Señal interrumpida · reconectando…</span>
                ) : audioMode && !useAudio ? (
                  <span className="text-amber-400/90">Sin audio de fondo · suena solo con la app abierta</span>
                ) : radioLabel ? (
                  <span className="text-slate-300">♪ {radioLabel}</span>
                ) : (
                  currentVideo.channelTitle
                )}
              </p>
            </button>

            <div className="flex flex-col items-center gap-0.5 shrink-0 sm:mx-auto">
              <div className="flex items-center gap-1 sm:gap-3">
                {/* Móvil, como YouTube Music: me gusta, transmitir, reproducir y siguiente (el resto, en el reproductor grande) */}
                <button
                  onClick={() => currentVideo && (isLive ? toggleFavoriteRadio(currentVideo) : toggleSaved(currentVideo))}
                  className={`sm:hidden p-2 transition-colors ${isCurrentSaved ? 'text-purple-400' : 'text-slate-300 hover:text-white'}`}
                  title={isCurrentSaved ? (isLive ? 'Quitar de radios favoritas' : 'Quitar de Tus me gusta') : isLive ? 'Agregar a radios favoritas' : 'Agregar a Tus me gusta'}
                  aria-label={isCurrentSaved ? (isLive ? 'Quitar de radios favoritas' : 'Quitar de Tus me gusta') : isLive ? 'Agregar a radios favoritas' : 'Agregar a Tus me gusta'}
                  aria-pressed={isCurrentSaved}
                >
                  <Heart className={`w-5 h-5 ${isCurrentSaved ? 'fill-purple-400' : ''}`} />
                </button>
                {canCast && (
                  <button
                    onClick={() => (castingMusic ? openFromBar() : setTvPicker(true))}
                    className={`sm:hidden p-2 transition-colors ${castingMusic ? 'text-emerald-300' : 'text-slate-300 hover:text-white'}`}
                    title={castingMusic ? `En ${castDevice}` : 'Transmitir a la TV'}
                    aria-label={castingMusic ? `Sonando en ${castDevice}` : 'Transmitir a la TV'}
                  >
                    <Cast className="w-5 h-5" />
                  </button>
                )}
                <button
                  onClick={playPrev}
                  className="hidden sm:inline-flex p-2 text-slate-400 hover:text-white transition-colors"
                  title="Anterior"
                  aria-label="Anterior"
                >
                  <SkipBack className="w-4 h-4" />
                </button>

                <button
                  onClick={togglePlay}
                  className="w-10 h-10 sm:w-9 sm:h-9 rounded-full cpn-play flex items-center justify-center transition-all hover:scale-105"
                  title={isPlaying ? 'Pausar' : 'Reproducir'}
                  aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 text-white fill-white" />
                  ) : (
                    <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                  )}
                </button>

                <button
                  onClick={() => {
                    const st = useMusicStore.getState()
                    // Última canción y la radio aún busca: avanzar en cuanto lleguen
                    if (st.currentIndex >= st.queue.length - 1 && isRadioLoadingRef.current) waitingForRadioRef.current = true
                    else playNext()
                  }}
                  disabled={isLastInQueue}
                  className="p-2 text-slate-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  title="Siguiente"
                  aria-label="Siguiente"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              {isLive ? (
                radioBehind > 3 ? (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold text-amber-400 uppercase tracking-wider font-mono">
                    −{formatTime(radioBehind)}
                  </span>
                ) : (
                <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> En vivo
                </span>
                )
              ) : (
                <div className="hidden sm:flex items-center gap-1 text-xs text-slate-600 font-mono">
                  <span>{formatTime(localPlayed * localDuration)}</span>
                  <span>·</span>
                  <span>{formatTime(localDuration)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Acciones — en móvil ocupan una segunda fila completa */}
          <div className="hidden sm:flex w-auto items-center justify-end gap-2 px-5 shrink-0">
            <span className="sm:hidden max-[359px]:hidden pl-1 text-[11px] text-slate-500 font-mono tabular-nums whitespace-nowrap">
              {isLive ? (
                radioBehind > 3 ? (
                  <span className="font-bold text-amber-400">−{formatTime(radioBehind)}</span>
                ) : (
                <span className="inline-flex items-center gap-1 font-sans font-bold text-emerald-400 uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> En vivo
                </span>
                )
              ) : (
                <>{formatTime(localPlayed * localDuration)} / {formatTime(localDuration)}</>
              )}
            </span>

            <div className="flex items-center gap-0.5 sm:gap-2">
              <div
                className="flex items-center"
                onMouseEnter={() => setShowVolumeSlider(true)}
                onMouseLeave={() => setShowVolumeSlider(false)}
              >
                <button
                  onClick={toggleMute}
                  className={`${iconBtn} text-slate-400 hover:text-white`}
                  title={isMuted ? 'Activar sonido' : 'Silenciar'}
                  aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <div
                  className={`hidden md:block overflow-hidden transition-all duration-200 ${showVolumeSlider ? 'w-20 opacity-100' : 'w-0 opacity-0'}`}
                >
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => setVolume(parseFloat(e.target.value))}
                    aria-label="Volumen"
                    className="w-20 accent-violet-500 cursor-pointer"
                  />
                </div>
              </div>

              <button
                onClick={() => currentVideo && (isLive ? toggleFavoriteRadio(currentVideo) : toggleSaved(currentVideo))}
                className={`${iconBtn} ${
                  isCurrentSaved ? 'text-purple-500 hover:text-purple-400' : 'text-slate-500 hover:text-white'
                }`}
                title={isCurrentSaved ? 'Quitar de guardadas' : 'Guardar'}
                aria-label={isCurrentSaved ? 'Quitar de guardadas' : 'Guardar'}
                aria-pressed={isCurrentSaved}
              >
                <Heart className={`w-4 h-4 ${isCurrentSaved ? 'fill-purple-500' : ''}`} />
              </button>

              <button
                onClick={() => {
                  toggleHighQuality()
                }}
                className={`${iconBtn} ${isLive ? 'hidden' : ''} ${audioBoost ? 'text-white bg-violet-500 rounded-full shadow-[0_0_12px_rgb(var(--acc-500)_/_0.55)]' : 'text-slate-500 hover:text-white'}`}
                title={
                  audioBoost
                    ? `Audio en alta calidad${currentBitrate ? ` (${currentBitrate} kbps)` : ''}`
                    : 'Activar audio en alta calidad'
                }
                aria-label="Audio en alta calidad"
                aria-pressed={audioBoost}
              >
                <Sparkles className="w-4 h-4" />
              </button>

              {/* Ver el video de la canción: se abre aparte (pausa la música), como en la sección Videos */}
              {canWatchVideo && (
                <button
                  onClick={openVideo}
                  className={`${iconBtn} text-slate-500 hover:text-white`}
                  title="Ver el video"
                  aria-label="Ver el video"
                >
                  <TvMinimalPlay className="w-4 h-4" />
                </button>
              )}

              <button
                onClick={() => (isQueueOpen ? closeQueue() : toggleQueue())}
                className={`${iconBtn} ${isQueueOpen ? 'text-violet-400' : 'text-slate-500 hover:text-white'}`}
                title={`Cola (${queue.length})`}
                aria-label={`Cola (${queue.length})`}
              >
                <ListMusic className="w-4 h-4" />
              </button>

              <button
                onClick={dismiss}
                className={`${iconBtn} text-slate-600 hover:text-white`}
                title="Cerrar"
                aria-label="Cerrar reproductor"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

/** ¿Es un video o una película (no una canción)? Por el título o por durar más de una hora sin ser un mix. */
function looksLikeVideo(v: { title: string; duration?: string; channelTitle?: string; isVideo?: boolean }): boolean {
  if (v.isVideo) return true
  const text = `${v.title} ${v.channelTitle ?? ''}`.toLowerCase()
  if (/pel[ií]cula|movie|film completo|cap[ií]tulo|episodio|temporada|documental|trailer|tr[aá]iler|serie completa|noticiero|en vivo tv/.test(text)) return true
  const secs = durationSeconds(v.duration)
  const musicMix = /mix|playlist|enganchados|grandes [eé]xitos|[aá]lbum|album|full album|concierto|live|en vivo|lo mejor|cumbias|baladas|music|m[uú]sica|songs|canciones|hits/.test(text)
  return secs >= 60 * 60 && !musicMix
}

function durationSeconds(d?: string): number {
  if (!d) return 0
  const iso = d.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/)
  if (iso) return Number(iso[1] || 0) * 3600 + Number(iso[2] || 0) * 60 + Number(iso[3] || 0)
  return d.split(':').reduce((acc, part) => acc * 60 + (Number(part) || 0), 0)
}

/** Otra subida de la misma canción (duración parecida) que no se haya probado. */
async function findAlternativeId(track: MusicVideo, tried: Set<string>): Promise<string | null> {
  try {
    // (con el artista limpio: «OzzyOsbourneVEVO» → «Ozzy Osbourne»)
    const who = parseTrackMeta(track).artist
    const q = `${track.title.replace(/\(.*?\)|\[.*?\]/g, '').trim()} ${track.title.toLowerCase().includes(who.toLowerCase()) ? '' : who}`.trim()
    const res = await fetch(`/api/youtube/music?q=${encodeURIComponent(q)}`)
    const data = (await res.json()) as { videos?: MusicVideo[] }
    const want = durationSeconds(track.duration)
    const options = (data.videos ?? []).filter((v) => !tried.has(v.id))
    // Solo la misma canción del mismo artista: si no aparece, mejor saltarla que poner otra
    const meta = parseTrackMeta(track)
    const artist = track.pending?.artist || meta.artist || track.channelTitle
    const song = track.pending?.title || splitTitle(track.title).song || track.title
    const best = bestTrack(
      options.map((v) => ({ id: v.id, title: v.title, channel: v.channelTitle, seconds: durationSeconds(v.duration) })),
      artist,
      song,
      want
    )
    return best?.id ?? null
  } catch {
    return null
  }
}

// Audífonos desconectados: el navegador pausa la música y no hay que reanudarla por el parlante.
let lastDeviceChange = 0
let onUnplug: (() => void) | null = null
if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
  try {
    navigator.mediaDevices.addEventListener('devicechange', () => {
      lastDeviceChange = Date.now()
      onUnplug?.()
    })
  } catch {}
}
function unpluggedRecently() {
  return Date.now() - lastDeviceChange < 3000
}

// Búsquedas de canciones pendientes en curso (para no repetirlas)
const pendingResolutions = new Map<string, Promise<string | null>>()
function resolvePendingId(track: MusicVideo): Promise<string | null> {
  const p = track.pending
  if (!p) return Promise.resolve(null)
  let job = pendingResolutions.get(track.id)
  if (!job) {
    const params = new URLSearchParams({ artist: p.artist, title: p.title, d: String(p.duration || 0) })
    job = fetch(`/api/catalog/resolve?${params}`)
      .then((r) => (r.ok ? r.json() : { id: null }))
      .then((d: { id?: string | null }) => d.id ?? null)
      .catch(() => null)
      .then((id) => {
        if (!id) pendingResolutions.delete(track.id)
        return id
      })
    pendingResolutions.set(track.id, job)
  }
  return job
}

const normSong = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
