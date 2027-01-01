'use client'
import SwipeRow from '@/components/SwipeRow'
import { useAppFlavor, brandName } from '@/lib/app-flavor'

import HelpTip from '@/components/HelpTip'
import QueueMenu from '@/components/QueueMenu'
import LibrarySearch from '@/components/LibrarySearch'
import { useSearchParams } from 'next/navigation'
import SimilarArtists from '@/components/SimilarArtists'

import { useOfflineStore } from '@/store/offlineStore'
import GenreTag, { useGenreCache } from '@/components/GenreTag'
import { songArtist, genreOfArtist, GENRE_LABELS, classifyLibrary } from '@/lib/library-radio'
import ArtistAboutCard from '@/components/ArtistAboutCard'
import { TrackDownloadIcon, GroupDownloadIcon, OfflineCountText } from '@/components/OfflineIcons'
import AudioLinksSection from '@/components/AudioLinksSection'
import BackupRestore from '@/components/BackupRestore'
import ArchiveSearchSection from '@/components/ArchiveSearchSection'
import { trackOrigin, ORIGIN_LABEL, type TrackOrigin } from '@/lib/track-origin'
import { useShallow } from 'zustand/react/shallow'
import { TrackStateOverlay } from '@/components/TrackState'
import LocalMusicSection from '@/components/LocalMusicSection'
import LibraryVideos from '@/components/LibraryVideos'
import DownloadsSection from '@/components/DownloadsSection'
import LibraryMixesSection from '@/components/LibraryMixesSection'
import { NtsLibraryCard } from '@/components/NtsClient'
import FollowedArtistsSection from '@/components/FollowedArtistsSection'
import { useMemo, useState, useEffect, useRef, useCallback } from 'react'
import { readSession, patchSession } from '@/lib/session-cache'
import Link from 'next/link'
import Image from 'next/image'
import {
  Trash2,
  Heart,
  Play,
  Plus,
  Search,
  Library,
  User,
  Disc3,
  Music2,
  ArrowLeft,
  X,
  Shuffle,
  List,
  LayoutGrid,
  ListPlus,
  ListMusic,
  Link2,
  AudioLines,
  ChevronRight,
  Download,
  Smartphone,
  MonitorPlay,
  Radio,
} from 'lucide-react'
import { useMusicStore, parseTrackMeta, type SavedTrack } from '@/store/musicStore'
import { withoutBlocked, useBlockedVersion } from '@/store/blockStore'
import { useLinksStore } from '@/store/linksStore'
import { usePlaylistStore } from '@/store/playlistStore'
import ViewToggle, { useView } from '@/components/ViewToggle'
import PlaylistCover from '@/components/PlaylistCover'
import type { MusicVideo } from '@/lib/youtube-music'
import BackButton from '@/components/BackButton'
import { markShuffle, useShuffleOn, SHUFFLE_ON } from '@/lib/shuffle-ui'
import { useProgressive } from '@/lib/use-progressive'
import { useSearchSuggestions } from '@/components/SearchSuggestions'

type Tab = 'all' | 'artists' | 'albums' | 'playlists'
/** Parte de la biblioteca que se ve (barra de botones de arriba) */
type Sec = 'mine' | 'videos' | 'downloads' | 'phone' | 'nts' | 'archive' | 'free' | 'links'
const SECS: Sec[] = ['mine', 'videos', 'downloads', 'phone', 'nts', 'archive', 'free', 'links']
type SortOrder = 'recent' | 'title' | 'artist'

export default function MusicLibraryClient() {
  const brand = brandName(useAppFlavor())
  const shuffleFilter = useShuffleOn('library-filter')
  const shuffleGenre = useShuffleOn('library-genre')
  const { liked, play, addToQueue, removeLiked, queue, currentIndex, isVisible, isPlaying } = useMusicStore(
    useShallow((s) => ({
      liked: s.saved,
      play: s.play,
      addToQueue: s.addToQueue,
      removeLiked: s.removeSaved,
      queue: s.queue,
      currentIndex: s.currentIndex,
      isVisible: s.isVisible,
      isPlaying: s.isPlaying,
    }))
  )
  const currentId = isVisible ? queue[currentIndex]?.id : undefined
  // La biblioteca junta las canciones guardadas con corazón y los discos agregados desde enlaces
  // o Internet Archive (así aparecen también en Canciones, Artistas y Álbumes)
  const linkTracks = useLinksStore((s) => s.tracks)
  const linkAlbums = useLinksStore((s) => s.albums)
  const removeLinkTrack = useLinksStore((s) => s.removeTrack)
  const downloadedItems = useOfflineStore((s) => s.items)
  const savedAlbums = useMusicStore((s) => s.savedAlbums)
  const blockedVersion = useBlockedVersion()
  // ♥ = Me gusta: solo las canciones que marcaste tú (no las de un álbum guardado o descargado)
  const likedIds = useMemo(() => new Set(liked.map((t) => t.id)), [liked])
  const toggleLike = (t: MusicVideo) => useMusicStore.getState().toggleSaved(t)
  const allSaved = useMemo<SavedTrack[]>(() => {
    const addedAt = new Map<string, number>()
    for (const a of linkAlbums) a.trackIds.forEach((id, i) => addedAt.set(id, a.addedAt - i))
    const known = new Set(liked.map((t) => t.id))
    const fromLinks = linkTracks
      .filter((t) => !known.has(t.id))
      .map((t, i) => ({ ...t, artist: t.channelTitle, album: t.album, savedAt: addedAt.get(t.id) ?? -i }))
    fromLinks.forEach((t) => known.add(t.id))
    // Álbumes guardados con su ♥ (sus canciones están en la biblioteca sin ♥ propio)
    const fromAlbums = savedAlbums.flatMap((al, ai) =>
      al.tracks
        .filter((t) => !known.has(t.id) && known.add(t.id))
        .map((t, i) => ({ ...t, artist: (t as { artist?: string }).artist || al.artist, album: t.album || al.title, savedAt: al.savedAt - ai - i / 1000 }))
    )
    // También lo descargado (discos completos de archive.org aunque no tengan ♥)
    const fromDownloads = Object.values(downloadedItems)
      .filter((i) => !known.has(i.track.id) && !i.track.streamUrl && known.add(i.track.id))
      .map((i) => ({ ...i.track, artist: i.track.channelTitle, album: i.track.album || i.groupTitle, savedAt: i.savedAt }))
    // Lo oculto («No me interesa») no se muestra (sigue guardado: se recupera en Configuración)
    return withoutBlocked([...liked, ...fromLinks, ...fromAlbums, ...fromDownloads])
  }, [liked, linkTracks, linkAlbums, downloadedItems, savedAlbums, blockedVersion])
  // Lo buscado en PulsoMusic por un lado y lo de Internet Archive (y otros enlaces) por otro
  const [origin, setOrigin] = useState<TrackOrigin | 'all'>('all')
  const originCounts = useMemo(() => {
    const c: Record<TrackOrigin, number> = { pulso: 0, archive: 0, links: 0 }
    for (const t of allSaved) c[trackOrigin(t)]++
    return c
  }, [allSaved])
  // (si ya no queda nada de esa parte, se vuelve a ver todo)
  const originOn = origin !== 'all' && originCounts[origin] > 0 ? origin : 'all'
  const saved = useMemo(() => (originOn === 'all' ? allSaved : allSaved.filter((t) => trackOrigin(t) === originOn)), [allSaved, originOn])
  const removeSaved = (id: string) => {
    if (liked.some((t) => t.id === id)) return removeLiked(id)
    // De un álbum guardado: sale del álbum (y el álbum, si queda vacío)
    const al = savedAlbums.find((a) => a.tracks.some((t) => t.id === id))
    if (al) {
      const rest = al.tracks.filter((t) => t.id !== id)
      useMusicStore.setState({ savedAlbums: rest.length ? savedAlbums.map((a) => (a.id === al.id ? { ...a, tracks: rest } : a)) : savedAlbums.filter((a) => a.id !== al.id) })
      return
    }
    if (linkTracks.some((t) => t.id === id)) return removeLinkTrack(id)
    // Solo descargada: se borra del teléfono
    const key = Object.values(downloadedItems).find((i) => i.track.id === id)?.key
    if (key) useOfflineStore.getState().removeKeys([key])
  }
  const [mounted, setMounted] = useState(false)
  // Vista Lista o Mosaico: la misma en todas las secciones
  const view = useView()
  const playlists = usePlaylistStore((s) => s.playlists)
  const openAdd = usePlaylistStore((s) => s.openAdd)
  const [tab, setTab] = useState<Tab>('all')
  const [sec, setSec] = useState<Sec>('mine')
  // Al volver atrás se ve la misma pestaña y filtro; /music/library?tab=playlists abre las playlists
  const libRestored = useRef(false)
  useEffect(() => {
    const saved = readSession<{ tab: Tab; sec?: Sec; artist: string | null; album: string | null; query: string; scrollY: number; origin?: TrackOrigin | 'all' }>('library-view')
    const qs = new URLSearchParams(window.location.search)
    const qSec = qs.get('seccion') as Sec | null
    if (qs.get('tab') === 'playlists') setTab('playlists')
    else if (qSec && SECS.includes(qSec)) setSec(qSec)
    else if (saved) {
      setTab(saved.tab)
      if (saved.sec && SECS.includes(saved.sec)) setSec(saved.sec)
      setSelectedArtist(saved.artist)
      setSelectedAlbum(saved.album)
      setQuery(saved.query)
      if (saved.origin) setOrigin(saved.origin)
      if (saved.scrollY) setTimeout(() => window.scrollTo(0, saved.scrollY), 120)
    }
    libRestored.current = true
    const save = () => patchSession('library-view', { scrollY: window.scrollY })
    window.addEventListener('pagehide', save)
    document.addEventListener('click', save, true)
    return () => {
      window.removeEventListener('pagehide', save)
      document.removeEventListener('click', save, true)
    }
  }, [])
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortOrder>('recent')
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null)
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(null)
  // Clasificación por género (MusicBrainz): se van conociendo en segundo plano
  const genres = useGenreCache()
  const [selectedGenre, setSelectedGenre] = useState<string | null>(null)
  useEffect(() => {
    const t = setTimeout(() => classifyLibrary().catch(() => {}), 1200)
    return () => clearTimeout(t)
  }, [saved.length])
  useEffect(() => {
    if (libRestored.current) patchSession('library-view', { tab, sec, artist: selectedArtist, album: selectedAlbum, query, origin })
  }, [tab, sec, selectedArtist, selectedAlbum, query, origin])

  // Persisted state via zustand is only populated after mount on the client.
  useEffect(() => setMounted(true), [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = saved.slice()

    if (selectedArtist) {
      list = list.filter((t) => (t.artist ?? parseTrackMeta(t).artist) === selectedArtist)
    }
    if (selectedAlbum) {
      list = list.filter((t) => (t.album ?? parseTrackMeta(t).album) === selectedAlbum)
    }
    if (selectedGenre) {
      list = list.filter((t) => genreOfArtist(songArtist(t), genres) === selectedGenre)
    }
    if (q) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.channelTitle.toLowerCase().includes(q) ||
          (t.artist ?? '').toLowerCase().includes(q) ||
          (t.album ?? '').toLowerCase().includes(q)
      )
    }

    if (sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title))
    else if (sort === 'artist')
      list.sort((a, b) => (a.artist ?? '').localeCompare(b.artist ?? ''))
    else list.sort((a, b) => b.savedAt - a.savedAt)

    return list
  }, [saved, query, sort, selectedArtist, selectedAlbum, selectedGenre, genres])

  // Cuántas canciones hay de cada género (para los botones de filtro)
  const genreCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of saved) {
      const g = genreOfArtist(songArtist(t), genres)
      if (g) m.set(g, (m.get(g) ?? 0) + 1)
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1])
  }, [saved, genres])

  const artists = useMemo(() => {
    const map = new Map<string, { count: number; cover: string }>()
    for (const t of saved) {
      const artist = t.artist ?? parseTrackMeta(t).artist
      const prev = map.get(artist)
      map.set(artist, { count: (prev?.count ?? 0) + 1, cover: prev?.cover ?? t.thumbnail })
    }
    return Array.from(map.entries())
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.count - a.count)
  }, [saved])

  const albums = useMemo(() => {
    const map = new Map<string, { artist: string; count: number; cover: string }>()
    for (const t of saved) {
      const meta = parseTrackMeta(t)
      const album = t.album ?? meta.album
      if (!album) continue
      const artist = t.artist ?? meta.artist
      const key = `${album}::${artist}`
      const prev = map.get(key)
      map.set(key, {
        artist,
        count: (prev?.count ?? 0) + 1,
        cover: prev?.cover ?? t.thumbnail,
      })
    }
    return Array.from(map.entries())
      .map(([key, v]) => {
        const [name] = key.split('::')
        return { name, ...v }
      })
      .sort((a, b) => b.count - a.count)
  }, [saved])

  // Autocompletado de la biblioteca: tus artistas, discos y canciones (sin consultar internet)
  const libNames = useMemo(
    () => Array.from(new Set([...artists.map((a) => a.name), ...albums.map((a) => a.name), ...saved.map((t) => t.title.replace(/^.+?\s[-–—]\s/, ""))])).filter(Boolean),
    [artists, albums, saved]
  )
  const suggestions = useSearchSuggestions({ kind: 'library', value: query, onChange: setQuery, onPick: setQuery, extra: libNames, remote: false })

  // Listas largas: se dibujan por partes (no traban la música al abrir la Biblioteca)
  const [shownTracks, moreTracks] = useProgressive(filtered)
  const [shownArtists, moreArtists] = useProgressive(artists)
  const [shownAlbums, moreAlbums] = useProgressive(albums)

  const playList = (videos: MusicVideo[], startIndex = 0) => play(videos, startIndex)
  // Canciones de un artista o de un álbum (para descargarlos desde la lista)
  // (en el orden en que se guardaron: los discos quedan en el orden de sus canciones)
  const byOrder = (list: SavedTrack[]) => [...list].sort((a, b) => b.savedAt - a.savedAt)
  const tracksOfArtist = (name: string) => byOrder(saved.filter((t) => (t.artist ?? parseTrackMeta(t).artist) === name))
  // Un disco es suyo y de su artista: los recopilatorios con el mismo nombre quedan separados
  const tracksOfAlbum = (name: string, artist?: string) =>
    byOrder(saved.filter((t) => (t.album ?? parseTrackMeta(t).album) === name && (!artist || (t.artist ?? parseTrackMeta(t).artist) === artist)))
  // ===== Quitar un álbum de la biblioteca (y su descarga) =====
  const [toDelete, setToDelete] = useState<{ name: string; artist?: string } | null>(null)
  // Una canción: sale de la biblioteca (también de Me gusta y de su disco) y se borra su descarga
  const removeSong = (t: MusicVideo) => removeTracks([t], false, `«${t.title.replace(/^.+?\s[-–—]\s/, '')}» se quitó de tu biblioteca`)
  const deleteAlbum = (al: { name: string; artist?: string }, keepInLibrary = false) => {
    removeTracks(tracksOfAlbum(al.name, al.artist), keepInLibrary, keepInLibrary ? `Se borró la descarga de «${al.name}»` : `«${al.name}» se quitó de tu biblioteca`)
    if (!keepInLibrary && selectedAlbum === al.name) setSelectedAlbum(null)
    setToDelete(null)
  }
  const removeTracks = (tracks: MusicVideo[], keepInLibrary: boolean, notice: string) => {
    const ids = new Set(tracks.map((t) => t.id))
    // Sus descargas (también las convertidas de YouTube: /api/stream?id=…), del teléfono y de la app
    const keyOf = (t: MusicVideo) => [t.audioUrl, /^[A-Za-z0-9_-]{11}$/.test(t.id) ? `/api/stream?id=${t.id}` : ''].filter(Boolean) as string[]
    const keys = new Set(tracks.flatMap(keyOf))
    const offline = useOfflineStore.getState()
    const dl = Object.values(offline.items).filter((i) => keys.has(i.key) || ids.has(i.track.id)).map((i) => i.key)
    if (dl.length) offline.removeKeys(dl)
    if (!keepInLibrary) {
      // Sale de todas partes: Me gusta, álbumes guardados y discos de enlaces / Internet Archive
      useMusicStore.setState((st) => ({
        saved: st.saved.filter((t) => !ids.has(t.id)),
        savedAlbums: st.savedAlbums.map((a) => ({ ...a, tracks: a.tracks.filter((t) => !ids.has(t.id)) })).filter((a) => a.tracks.length),
      }))
      useLinksStore.setState((st) => ({
        tracks: st.tracks.filter((t) => !ids.has(t.id)),
        albums: st.albums.map((a) => ({ ...a, trackIds: a.trackIds.filter((id) => !ids.has(id)) })).filter((a) => a.trackIds.length),
      }))
      // Tampoco queda pendiente de descarga
      useOfflineStore.setState((st) => ({
        failures: Object.fromEntries(Object.entries(st.failures).filter(([k, f]) => !keys.has(k) && !ids.has(f.track.id))),
      }))
    }
    useOfflineStore.getState().notify(`${notice}${!keepInLibrary && dl.length ? ' y del teléfono' : ''}`)
  }
  // Al abrir un artista: primero sus discos (al tocar uno se ven sus canciones)
  const artistAlbums = useMemo(() => (selectedArtist ? albums.filter((a) => a.artist === selectedArtist) : []), [albums, selectedArtist])
  const [showArtistSongs, setShowArtistSongs] = useState(false)
  useEffect(() => setShowArtistSongs(false), [selectedArtist])
  // Búsqueda desde el buscador de arriba (/music/library?q=…): se queda en la Biblioteca
  const params = useSearchParams()
  const headerQuery = params.get('q') || ''
  // «Ir al álbum» desde el reproductor (/music/library?album=ID): ese disco solo, como su página
  const focusAlbumId = params.get('album')
  const focusAlbum = useLinksStore((s) => (focusAlbumId ? s.albums.find((a) => a.id === focusAlbumId) : undefined))
  useEffect(() => {
    if (focusAlbum) window.scrollTo(0, 0)
  }, [focusAlbum?.id])
  const libArtistOf = useCallback((t: MusicVideo) => (t as SavedTrack).artist ?? parseTrackMeta(t).artist, [])
  const libAlbumOf = useCallback((t: MusicVideo) => (t as SavedTrack).album ?? parseTrackMeta(t).album ?? '', [])
  const openAlbum = (al: { name: string; artist: string }) => {
    setSelectedArtist(al.artist)
    setSelectedAlbum(al.name)

  }
  /** Reproducir una lista completa: en orden o en aleatorio */
  const playAll = (list: MusicVideo[], shuffle = false) => {
    if (!list.length) return
    const st = useMusicStore.getState()
    if (shuffle !== st.shuffle) st.toggleShuffle()
    play(list, shuffle ? Math.floor(Math.random() * list.length) : 0)
  }
  const PlayBtn = ({ list, label, overlay = false }: { list: MusicVideo[]; label: string; overlay?: boolean }) => (
    <button
      onClick={(e) => {
        e.stopPropagation()
        e.preventDefault()
        playAll(list)
      }}
      className={`shrink-0 w-9 h-9 rounded-full cpn-play bg-violet-500 text-white flex items-center justify-center ${overlay ? 'shadow-lg' : ''}`}
      aria-label={`Reproducir ${label}`}
      title={`Reproducir ${label} completo`}
    >
      <Play className="w-4 h-4 fill-white ml-0.5" />
    </button>
  )

  const clearSubFilters = () => {
    // Si se abrió como "página" (con su entrada en el historial), atrás la cierra
    if (window.history.state?.cpnLibFilter) return window.history.back()
    setSelectedArtist(null)
    setSelectedAlbum(null)
  }

  // Botón de la barra de arriba: muestra esa parte desde su comienzo (y el botón queda a la vista)
  const pick = (next: Sec, nextTab?: Tab) => {
    setSec(next)
    if (nextTab) setTab(nextTab)
    setSelectedArtist(null)
    setSelectedAlbum(null)
    setSelectedGenre(null)
    if (window.scrollY > 260) window.scrollTo({ top: 200 })
    requestAnimationFrame(() => document.querySelector('[role="tablist"][aria-label="Partes de tu biblioteca"] [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }))
  }

  // Artista o álbum abierto: arriba del todo y con entrada en el historial (el «atrás» del teléfono
  // vuelve a la biblioteca en vez de salir de ella)
  useEffect(() => {
    if (!(selectedArtist || selectedAlbum) || !libRestored.current) return
    window.scrollTo({ top: 0 })
    try {
      if (!window.history.state?.cpnLibFilter) window.history.pushState({ ...window.history.state, cpnLibFilter: true }, '')
    } catch {}
  }, [selectedArtist, selectedAlbum])
  useEffect(() => {
    const onPop = () => {
      if (!window.history.state?.cpnLibFilter) {
        setSelectedArtist(null)
        setSelectedAlbum(null)
      }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  if (!mounted) {
    return (
      <div className="pt-20 bg-obsidian pb-8">
        <div className="max-w-7xl mx-auto px-4 py-12 text-slate-500 text-sm">Cargando biblioteca...</div>
      </div>
    )
  }

  const activeSubFilter = selectedArtist || selectedAlbum

  if (focusAlbum)
    return (
      <div className="pt-20 bg-obsidian pb-8">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
          <BackButton fallbackHref="/music/library" className="inline-flex items-center gap-1.5 text-slate-500 hover:text-violet-400 text-xs font-medium transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver
          </BackButton>
          <p className="mt-3 mb-1 text-[11px] font-semibold uppercase tracking-wider text-violet-300">Disco de tu biblioteca</p>
          <h1 className="text-white text-2xl font-extrabold font-display mb-4">{focusAlbum.title}</h1>
          <AudioLinksSection focusId={focusAlbum.id} />
        </div>
      </div>
    )

  return (
    <div className="pt-20 bg-obsidian pb-8">
      {/* Quitar un álbum: de la biblioteca y del teléfono, o solo su descarga */}
      {toDelete && (() => {
        const tr = tracksOfAlbum(toDelete.name, toDelete.artist)
        const keys = new Set(tr.flatMap((t) => [t.audioUrl, /^[A-Za-z0-9_-]{11}$/.test(t.id) ? `/api/stream?id=${t.id}` : ''].filter(Boolean) as string[]))
        const ids = new Set(tr.map((t) => t.id))
        const dlCount = Object.values(downloadedItems).filter((i) => keys.has(i.key) || ids.has(i.track.id)).length
        return (
          <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={`Quitar ${toDelete.name}`}>
            <button className="absolute inset-0 bg-black/60" onClick={() => setToDelete(null)} aria-label="Cancelar" />
            <div className="relative w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-surface-1 border border-white/10 p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
              <p className="text-white font-bold">Quitar «{toDelete.name}»</p>
              <p className="text-slate-400 text-sm mt-1">
                {tr.length} {tr.length === 1 ? 'canción' : 'canciones'}
                {dlCount ? ` · ${dlCount} descargadas en el teléfono` : ''}. Sus canciones con ♥ también salen de Me gusta.
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <button onClick={() => deleteAlbum(toDelete)} className="w-full py-3 rounded-full bg-red-500 text-white text-sm font-bold">
                  Quitar de la biblioteca{dlCount ? ' y borrar la descarga' : ''}
                </button>
                {dlCount > 0 && (
                  <button onClick={() => deleteAlbum(toDelete, true)} className="w-full py-3 rounded-full bg-surface-2 border border-white/10 text-slate-200 text-sm font-semibold">
                    Solo borrar la descarga (queda en la biblioteca)
                  </button>
                )}
                <button onClick={() => setToDelete(null)} className="w-full py-2.5 text-slate-400 text-sm">Cancelar</button>
              </div>
            </div>
          </div>
        )
      })()}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <BackButton
              fallbackHref="/music"
              className="inline-flex items-center gap-1.5 text-slate-500 hover:text-violet-400 text-xs font-medium mb-3 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver
            </BackButton>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-violet-600 to-purple-600 flex items-center justify-center shadow-lg shadow-violet-900/30">
                <Library className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="flex items-center gap-2 text-3xl sm:text-4xl font-black text-white leading-tight">Mi biblioteca <HelpTip title="Tu biblioteca" text="Todo lo que guardas con ♥: canciones (Me gusta), álbumes, playlists y discos. La lupa de arriba busca primero en tu biblioteca y luego en internet. Los botones de arriba muestran cada parte. El ícono de persona respalda todo en tu cuenta." /></h1>
                <p className="text-slate-500 text-sm mt-0.5">
                  {allSaved.length} {allSaved.length === 1 ? 'canción guardada' : 'canciones guardadas'}
                </p>
              </div>
            </div>
          </div>

        </div>

        {/* Barra de arriba (se desliza de lado): cada botón muestra una parte de la biblioteca */}
        {!activeSubFilter && (
          <div className="sticky top-16 z-30 -mx-4 sm:-mx-6 lg:-mx-8 py-2.5 mb-5 bg-obsidian/95 backdrop-blur-md border-b border-white/5">
            <div role="tablist" aria-label="Partes de tu biblioteca" className="flex items-center gap-2 overflow-x-auto px-4 sm:px-6 lg:px-8 scroll-px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <TabButton active={sec === 'mine' && tab === 'all'} onClick={() => pick('mine', 'all')} icon={<Music2 className="w-4 h-4" />} label={`Canciones (${saved.length})`} />
              <TabButton active={sec === 'mine' && tab === 'artists'} onClick={() => pick('mine', 'artists')} icon={<User className="w-4 h-4" />} label={`Artistas (${artists.length})`} />
              <TabButton active={sec === 'mine' && tab === 'albums'} onClick={() => pick('mine', 'albums')} icon={<Disc3 className="w-4 h-4" />} label={`Álbumes (${albums.length})`} />
              <TabButton active={sec === 'mine' && tab === 'playlists'} onClick={() => pick('mine', 'playlists')} icon={<ListMusic className="w-4 h-4" />} label={`Playlists (${playlists.length})`} />
              <TabButton active={sec === 'videos'} onClick={() => pick('videos')} icon={<MonitorPlay className="w-4 h-4" />} label="Videos" />
              <TabButton active={sec === 'downloads'} onClick={() => pick('downloads')} icon={<Download className="w-4 h-4" />} label="Descargas" />
              <TabButton active={sec === 'phone'} onClick={() => pick('phone')} icon={<Smartphone className="w-4 h-4" />} label="En este teléfono" />
              <TabButton active={sec === 'nts'} onClick={() => pick('nts')} icon={<Radio className="w-4 h-4" />} label="Radios NTS" />
              <TabButton active={sec === 'archive'} onClick={() => pick('archive')} icon={<Library className="w-4 h-4" />} label="Internet Archive" />
              <TabButton active={sec === 'free'} onClick={() => pick('free')} icon={<Library className="w-4 h-4" />} label="Música libre" />
              <TabButton active={sec === 'links'} onClick={() => pick('links')} icon={<Link2 className="w-4 h-4" />} label="Desde un enlace" />
              <Link
                href="/music/convertir"
                className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold font-display whitespace-nowrap bg-surface-2/60 border border-white/8 text-slate-300 hover:text-white"
              >
                <AudioLines className="w-4 h-4 text-cyan-300" /> Convertir YouTube
              </Link>
            </div>
          </div>
        )}

        {/* Al abrir un artista o un álbum se ve como su propia página: solo eso, arriba del todo */}
        {activeSubFilter ? (
          <button
            onClick={clearSubFilters}
            className="mb-5 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold bg-surface-1 border border-white/10 text-slate-200"
          >
            <ArrowLeft className="w-4 h-4" /> Volver a la biblioteca
          </button>
        ) : sec === 'mine' ? (
          <>
        {/* Buscador de toda tu biblioteca: artistas, álbumes, canciones y playlists */}
        {/* Lo buscado con la lupa de arriba (aquí mismo, sin salir de la Biblioteca) */}
        {saved.length > 0 && !!headerQuery && (
        <LibrarySearch
          key={headerQuery}
          query={headerQuery}
          songs={saved}
          artists={artists}
          albums={albums}
          artistOf={libArtistOf}
          albumOf={libAlbumOf}
          onArtist={(name) => {
            setTab('artists')
            setSelectedAlbum(null)
            setSelectedArtist(name)
          }}
          onAlbum={(al) => {
            setTab('albums')
            openAlbum(al)
          }}
        />
        )}

        {/* Biblioteca vacía (p. ej. recién reinstalada la app): recuperar lo que había */}
        {allSaved.length === 0 && playlists.length === 0 && useMusicStore.getState().savedAlbums.length === 0 && (
          <div className="mb-6 rounded-2xl bg-violet-500/10 border border-violet-400/30 p-4">
            <p className="text-white font-semibold text-sm">¿Reinstalaste la app?</p>
            <p className="text-slate-300 text-xs mt-1">
              Inicia sesión en tu cuenta (arriba, el ícono de persona) si la usabas, o elige el archivo {brand}-respaldo.json de la carpeta Descargas/{brand} para que vuelvan tus playlists, Me gusta y álbumes.
            </p>
            <BackupRestore compact />
          </div>
        )}
        {tab === 'all' && <LibraryMixesSection />}
          </>
        ) : (
          <div className="mb-10">
            {sec === 'downloads' && <DownloadsSection />}
            {sec === 'phone' && <LocalMusicSection />}
            {sec === 'nts' && <NtsLibraryCard />}
            {sec === 'archive' && <ArchiveSearchSection />}
            {sec === 'free' && <ArchiveSearchSection variant="free" />}
            {sec === 'links' && <AudioLinksSection />}
            {sec === 'videos' && <LibraryVideos />}
          </div>
        )}

        {/* Empty state */}
        {sec !== 'mine' && !activeSubFilter ? null : allSaved.length === 0 && playlists.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 gap-4 border border-dashed border-white/10 rounded-2xl">
            <Heart className="w-14 h-14 text-slate-800" />
            <div className="text-center">
              <p className="text-slate-400 text-base font-medium mb-1">Aún no has guardado canciones</p>
              <p className="text-slate-600 text-sm">
                Toca el corazón en cualquier canción para guardarla aquí.
              </p>
            </div>
            <Link
              href="/music"
              className="mt-3 inline-flex items-center gap-2 bg-violet-600 hover:bg-violet-500 text-white font-semibold px-5 py-2.5 rounded-full text-sm transition-colors"
            >
              Explorar música
            </Link>
          </div>
        ) : (
          <>
            {/* De dónde vienen: lo buscado en PulsoMusic, Internet Archive u otros enlaces (cada parte aparte) */}
            {tab !== 'playlists' && !activeSubFilter && originCounts.pulso < allSaved.length && (
              <div role="group" aria-label="De dónde vienen las canciones" className="flex gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 mb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {(['all', 'pulso', 'archive', 'links'] as const)
                  .filter((o) => o === 'all' || originCounts[o] > 0)
                  .map((o) => (
                    <button
                      key={o}
                      onClick={() => setOrigin(o)}
                      aria-pressed={originOn === o}
                      className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-colors ${
                        originOn === o ? 'bg-violet-600 border-violet-500 text-white' : 'bg-surface-1 border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      {o === 'all' ? `Todas (${allSaved.length})` : `${ORIGIN_LABEL[o]} (${originCounts[o]})`}
                    </button>
                  ))}
              </div>
            )}
            <div className="flex justify-end -mt-2 mb-4">
              <ViewToggle />
            </div>

            {/* Sub filter chip */}
            {activeSubFilter && (
              <div className="flex flex-wrap items-center gap-2 mb-4">
                <span className="text-slate-500 text-xs">Filtrando por:</span>
                <button
                  onClick={clearSubFilters}
                  className="inline-flex items-center gap-1.5 bg-violet-600/20 text-violet-300 border border-violet-500/30 rounded-full px-3 py-1 text-xs font-medium hover:bg-violet-600/30 transition-colors"
                >
                  {selectedArtist ? `Artista: ${selectedArtist}` : `Álbum: ${selectedAlbum}`}
                  <X className="w-3 h-3" />
                </button>
                {selectedArtist && selectedAlbum && (
                  <button
                    onClick={() => setSelectedAlbum(null)}
                    className="inline-flex items-center gap-1.5 bg-fuchsia-600/20 text-fuchsia-200 border border-fuchsia-500/30 rounded-full px-3 py-1 text-xs font-medium"
                    aria-label={`Volver a ${selectedArtist}`}
                  >
                    Álbum: {selectedAlbum}
                    <X className="w-3 h-3" />
                  </button>
                )}
                <button
                  onClick={() => playAll(filtered)}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold bg-violet-500 text-white"
                >
                  <Play className="w-3.5 h-3.5 fill-white" /> Reproducir
                </button>
                <button
                  onClick={() => (playAll(filtered, true), markShuffle('library-filter'))}
                  aria-pressed={shuffleFilter}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border border-white/10 text-slate-300 hover:text-white ${shuffleFilter ? SHUFFLE_ON : ''}`}
                >
                  <Shuffle className="w-3.5 h-3.5" /> Aleatorio
                </button>
                <button
                  onClick={() => openAdd(filtered)}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border border-white/10 text-slate-300 hover:text-white"
                >
                  <ListPlus className="w-3.5 h-3.5" /> Todas a una playlist
                </button>
                {selectedAlbum && (
                  <button
                    onClick={() => setToDelete({ name: selectedAlbum, artist: selectedArtist ?? undefined })}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border border-red-400/30 text-red-300 hover:bg-red-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Quitar álbum
                  </button>
                )}
              </div>
            )}

            {/* Biografía del artista (y reseña del álbum) al ver uno */}
            {activeSubFilter && (selectedArtist || filtered[0]?.channelTitle) && (
              <ArtistAboutCard
                artist={selectedArtist || filtered[0]?.channelTitle || ''}
                album={selectedAlbum || undefined}
                className="mb-5"
              />
            )}

            {/* Artista: sus discos primero */}
            {selectedArtist && !selectedAlbum && artistAlbums.length > 0 && (
              <section className="mb-6">
                <h2 className="text-white font-bold text-lg font-display mb-3">Álbumes de {selectedArtist}</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {artistAlbums.map((al) => (
                    <div
                      key={al.name}
                      role="button"
                      tabIndex={0}
                      onClick={() => openAlbum(al)}
                      onKeyDown={(e) => e.key === 'Enter' && openAlbum(al)}
                      className="relative cursor-pointer group bg-surface-1 border border-white/8 rounded-xl overflow-hidden hover:border-violet-500/30"
                    >
                      <div className="relative aspect-square bg-surface-2">
                        {al.cover ? (
                          <Image src={al.cover} alt={al.name} fill sizes="(max-width: 640px) 50vw, 20vw" className="object-cover group-hover:scale-105 transition-transform duration-500" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Disc3 className="w-10 h-10 text-slate-700" />
                          </div>
                        )}
                        <span className="absolute right-2 bottom-2 z-[1]">
                          <PlayBtn overlay list={tracksOfAlbum(al.name, al.artist)} label={al.name} />
                        </span>
                        <span className="absolute right-2 top-2 z-[1]">
                          <QueueMenu overlay tracks={tracksOfAlbum(al.name, al.artist)} label={`Agregar ${al.name} a la cola`} />
                        </span>
                      </div>
                      <div className="p-2.5">
                        <p className="text-white font-semibold text-sm truncate">{al.name}</p>
                        <p className="text-slate-500 text-xs truncate">
                          {al.artist} · {al.count} {al.count === 1 ? 'canción' : 'canciones'}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => setShowArtistSongs((v) => !v)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold bg-surface-1 border border-white/10 text-slate-200"
                  aria-expanded={showArtistSongs}
                >
                  {showArtistSongs ? 'Ocultar las canciones' : `Ver todas sus canciones (${filtered.length})`}
                </button>
              </section>
            )}

            {/* ALL SONGS TAB */}
            {(tab === 'all' || activeSubFilter) && !(selectedArtist && !selectedAlbum && artistAlbums.length > 0 && !showArtistSongs) && (
              <>
                {/* Por género (MusicBrainz) */}
                {genreCounts.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1 mb-4 [scrollbar-width:none]">
                    <button
                      onClick={() => setSelectedGenre(null)}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold ${!selectedGenre ? 'bg-white text-obsidian' : 'bg-surface-2/60 border border-white/8 text-slate-300'}`}
                    >
                      Todos los géneros
                    </button>
                    {genreCounts.map(([g, n]) => (
                      <button
                        key={g}
                        onClick={() => setSelectedGenre(selectedGenre === g ? null : g)}
                        className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold ${selectedGenre === g ? 'bg-violet-500 text-white' : 'bg-surface-2/60 border border-white/8 text-slate-300'}`}
                      >
                        {GENRE_LABELS[g]} <span className="opacity-70">({n})</span>
                      </button>
                    ))}
                  </div>
                )}
                {selectedGenre && filtered.length > 0 && (
                  <div className="flex items-center gap-2 mb-4">
                    <button onClick={() => playAll(filtered)} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold bg-violet-500 text-white">
                      <Play className="w-3.5 h-3.5 fill-white" /> Reproducir {GENRE_LABELS[selectedGenre]}
                    </button>
                    <button onClick={() => (playAll(filtered, true), markShuffle('library-genre'))} aria-pressed={shuffleGenre} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border border-white/10 text-slate-300 hover:text-white ${shuffleGenre ? SHUFFLE_ON : ''}`}>
                      <Shuffle className="w-3.5 h-3.5" /> Aleatorio
                    </button>
                  </div>
                )}
                {/* Search + sort */}
                <div className="flex flex-wrap items-center gap-3 mb-5">
                  <div className="relative flex-1 min-w-[200px] max-w-md">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Buscar en tu biblioteca..."
                      className="w-full bg-surface-1 border border-white/10 text-white placeholder-slate-600 rounded-full pl-10 pr-4 py-2.5 text-sm focus:outline-none focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/15 transition-all"
                      {...suggestions.inputProps}
                    />
                    {suggestions.dropdown}
                  </div>
                  <select
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortOrder)}
                    className="bg-surface-1 border border-white/10 text-white text-sm rounded-full px-4 py-2.5 focus:outline-none focus:border-violet-500/50 cursor-pointer"
                  >
                    <option value="recent">Añadidas recientemente</option>
                    <option value="title">Título (A-Z)</option>
                    <option value="artist">Artista (A-Z)</option>
                  </select>
                </div>

                {/* Track list */}
                {filtered.length === 0 ? (
                  <div className="text-center py-16 text-slate-600 text-sm">
                    No se encontraron canciones.
                  </div>
                ) : view === 'grid' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                    {shownTracks.map((track, idx) => {
                      const isCurrent = currentId === track.id
                      return (
                        <div
                          key={track.id}
                          className={`group relative rounded-xl overflow-hidden border transition-colors shadow-rim ${
                            isCurrent ? 'bg-violet-500/15 border-violet-500/50' : 'bg-surface-1 border-white/8 hover:border-violet-500/30'
                          }`}
                        >
                          <button onClick={() => playList(filtered, idx)} className="block w-full text-left">
                            <div className="relative aspect-square bg-surface-2">
                              {track.thumbnail && (
                                <Image
                                  src={track.thumbnail}
                                  alt={track.title}
                                  fill
                                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
                                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                                />
                              )}
                              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                              <TrackStateOverlay id={track.id} />
                              <span className="absolute right-2 bottom-2 w-9 h-9 rounded-full bg-violet-500 shadow-glow flex items-center justify-center">
                                {isCurrent && isPlaying ? (
                                  <span className="flex items-end gap-[2px] h-3.5">
                                    {[0, 150, 300].map((d) => (
                                      <span key={d} className="w-[3px] h-full bg-white rounded-full origin-bottom animate-eq" style={{ animationDelay: `${d}ms` }} />
                                    ))}
                                  </span>
                                ) : (
                                  <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                                )}
                              </span>
                              {track.duration && (
                                <span className="absolute left-2 bottom-2 text-[10px] font-mono text-white/90 bg-black/60 px-1.5 py-0.5 rounded">
                                  {track.duration}
                                </span>
                              )}
                            </div>
                            <div className="p-2.5">
                              <p className={`text-sm leading-tight font-semibold font-display line-clamp-2 ${isCurrent ? 'text-emerald-400' : 'text-white'}`}>
                                {track.title.replace(/^[^-–]+[-–]\s*/, '') || track.title}
                              </p>
                              <p className="text-slate-400 text-xs truncate mt-0.5">
                                {track.artist ?? track.channelTitle}
                                <GenreTag artist={songArtist(track)} cache={genres} />
                              </p>
                            </div>
                          </button>
                          <div className="absolute right-1.5 top-1.5 flex items-center gap-1">
                            <TrackDownloadIcon track={track} overlay />
                            <button
                              onClick={() => openAdd([track])}
                              className="w-8 h-8 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center text-white hover:text-violet-300"
                              aria-label="Agregar a playlist"
                              title="Agregar a playlist"
                            >
                              <ListPlus className="w-4 h-4" />
                            </button>
                            <QueueMenu tracks={[track]} overlay />
                            <button
                              onClick={() => toggleLike(track)}
                              className={`w-8 h-8 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center ${likedIds.has(track.id) ? 'text-purple-400' : 'text-white/80 hover:text-white'}`}
                              aria-pressed={likedIds.has(track.id)}
                              aria-label={likedIds.has(track.id) ? 'Quitar de Me gusta' : 'Me gusta'}
                              title={likedIds.has(track.id) ? 'Quitar de Me gusta' : 'Me gusta'}
                            >
                              <Heart className={`w-4 h-4 ${likedIds.has(track.id) ? 'fill-purple-400' : ''}`} />
                            </button>
                            <TrashConfirm overlay onConfirm={() => removeSong(track)} label={track.title} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <ul className="divide-y divide-white/5 border border-white/5 rounded-xl overflow-hidden bg-obsidian">
                    {shownTracks.map((track, idx) => (
                      // Toda la fila pone a sonar la canción (los botones de la fila hacen lo suyo)
                      <li key={track.id}>
                      <SwipeRow track={track} onRemove={() => removeSong(track)} removeLabel="Quitar">
                      <div
                        onClick={() => playList(filtered, idx)}
                        className={`group flex items-center gap-3 px-3 sm:px-4 py-2.5 cursor-pointer hover:bg-white/5 active:bg-white/10 transition-colors ${track.id === currentId ? 'bg-emerald-500/5' : ''}`}
                      >
                        <div className="w-6 text-center text-slate-600 text-xs tabular-nums shrink-0 hidden sm:block">
                          {idx + 1}
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            playList(filtered, idx)
                          }}
                          className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-surface-2 group/thumb"
                          title="Reproducir"
                        >
                          {track.thumbnail && (
                            <Image src={track.thumbnail} alt={track.title} fill sizes="44px" className="object-cover" />
                          )}
                          <div className="absolute inset-0 bg-black/0 group-hover/thumb:bg-black/60 flex items-center justify-center transition-colors">
                            <Play className="w-4 h-4 text-white fill-white opacity-0 group-hover/thumb:opacity-100 transition-opacity" />
                          </div>
                          <TrackStateOverlay id={track.id} size="sm" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-medium truncate ${track.id === currentId ? 'text-emerald-400' : 'text-white'}`}>
                            {track.title.replace(/^[^-–]+[-–]\s*/, '') || track.title}
                          </p>
                          <p className="text-slate-500 text-xs truncate">
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                setTab('artists')
                                setSelectedArtist(track.artist ?? parseTrackMeta(track).artist)
                              }}
                              className="hover:text-violet-400 transition-colors"
                            >
                              {track.artist ?? track.channelTitle}
                            </button>
                            {track.album && (
                              <>
                                <span className="text-slate-700"> · </span>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setTab('albums')
                                    setSelectedAlbum(track.album!)
                                  }}
                                  className="hover:text-violet-400 transition-colors"
                                >
                                  {track.album}
                                </button>
                              </>
                            )}
                            <GenreTag artist={songArtist(track)} cache={genres} />
                          </p>
                        </div>
                        {track.duration && (
                          <span className="text-slate-600 text-xs font-mono hidden md:block">
                            {track.duration}
                          </span>
                        )}
                        <div className="flex items-center gap-1 shrink-0">
                          <TrackDownloadIcon track={track} />
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              openAdd([track])
                            }}
                            className="p-2 text-slate-500 hover:text-violet-400 transition-colors"
                            title="Agregar a playlist"
                            aria-label="Agregar a playlist"
                          >
                            <ListPlus className="w-4 h-4" />
                          </button>
                          <QueueMenu tracks={[track]} className="[&>button]:border-0 [&>button]:text-slate-500 [&>button]:w-8 [&>button]:h-8" />
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleLike(track)
                            }}
                            className={`p-2 transition-colors ${likedIds.has(track.id) ? 'text-purple-500 hover:text-purple-400' : 'text-slate-500 hover:text-white'}`}
                            aria-pressed={likedIds.has(track.id)}
                            aria-label={likedIds.has(track.id) ? 'Quitar de Me gusta' : 'Me gusta'}
                            title={likedIds.has(track.id) ? 'Quitar de Me gusta' : 'Me gusta'}
                          >
                            <Heart className={`w-4 h-4 ${likedIds.has(track.id) ? 'fill-purple-500' : ''}`} />
                          </button>
                          <TrashConfirm onConfirm={() => removeSong(track)} label={track.title} />
                        </div>
                      </div>
                      </SwipeRow>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {/* ARTISTS TAB */}
            {/* Al acercarse al final de la lista se agregan más filas */}
            {(tab === 'all' || activeSubFilter) && shownTracks.length < filtered.length && <div ref={moreTracks} className="h-16" aria-hidden />}
            {tab === 'artists' && !selectedArtist && !selectedAlbum && view === 'list' && (
              <ul className="divide-y divide-white/5 border border-white/5 rounded-xl overflow-hidden bg-obsidian">
                {shownArtists.map((a) => (
                  <li key={a.name} onClick={() => setSelectedArtist(a.name)} className="flex items-center gap-3 px-3 sm:px-4 py-2.5 cursor-pointer hover:bg-white/5 active:bg-white/10">
                    <span className="relative w-12 h-12 rounded-full overflow-hidden shrink-0 bg-surface-2 flex items-center justify-center">
                      {a.cover ? <Image src={a.cover} alt="" fill sizes="48px" className="object-cover" /> : <User className="w-5 h-5 text-slate-600" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-white text-sm font-semibold truncate">{a.name}</span>
                      <span className="block text-slate-500 text-xs">
                        {a.count} {a.count === 1 ? 'canción' : 'canciones'}
                        <OfflineCountText tracks={tracksOfArtist(a.name)} />
                      </span>
                    </span>
                    <GroupDownloadIcon group={{ id: `artist-${a.name}`, title: a.name, cover: a.cover }} tracks={tracksOfArtist(a.name)} />
                    <PlayBtn list={tracksOfArtist(a.name)} label={a.name} />
                  </li>
                ))}
              </ul>
            )}
            {tab === 'artists' && !selectedArtist && !selectedAlbum && view === 'grid' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                {shownArtists.map((a) => (
                  <div
                    key={a.name}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedArtist(a.name)}
                    className="relative cursor-pointer group text-left bg-surface-1 border border-white/8 rounded-xl p-4 hover:border-violet-500/30 hover:bg-surface-1 transition-all hover:-translate-y-0.5"
                  >
                    <span className="absolute top-2 right-2 z-[1]">
                      <GroupDownloadIcon overlay group={{ id: `artist-${a.name}`, title: a.name, cover: a.cover }} tracks={tracksOfArtist(a.name)} />
                    </span>
                    <span className="absolute left-2 top-2 z-[1]">
                      <PlayBtn overlay list={tracksOfArtist(a.name)} label={a.name} />
                    </span>
                    <div className="relative aspect-square rounded-full overflow-hidden mx-auto mb-3 w-28 sm:w-32 bg-surface-2 shadow-lg">
                      {a.cover ? (
                        <Image src={a.cover} alt={a.name} fill sizes="128px" className="object-cover group-hover:scale-105 transition-transform duration-500" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <User className="w-10 h-10 text-slate-700" />
                        </div>
                      )}
                    </div>
                    <p className="text-white font-semibold text-sm truncate text-center">{a.name}</p>
                    <p className="text-slate-500 text-xs text-center mt-0.5">
                      {a.count} {a.count === 1 ? 'canción' : 'canciones'}
                      <OfflineCountText tracks={tracksOfArtist(a.name)} />
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* ALBUMS TAB */}
            {tab === 'artists' && !selectedArtist && !selectedAlbum && shownArtists.length < artists.length && <div ref={moreArtists} className="h-16" aria-hidden />}
            {tab === 'albums' && !selectedArtist && !selectedAlbum && (
              <>
                {albums.length === 0 ? (
                  <div className="text-center py-16 border border-dashed border-white/10 rounded-xl">
                    <Disc3 className="w-10 h-10 text-slate-800 mx-auto mb-3" />
                    <p className="text-slate-500 text-sm">
                      No detectamos álbumes en tus canciones guardadas todavía.
                    </p>
                    <p className="text-slate-700 text-xs mt-1">
                      Los álbumes se extraen del título del video cuando están disponibles.
                    </p>
                  </div>
                ) : view === 'list' ? (
                  <ul className="divide-y divide-white/5 border border-white/5 rounded-xl overflow-hidden bg-obsidian">
                    {shownAlbums.map((al) => (
                      <li
                        key={`${al.name}-${al.artist}`}
                        onClick={() => openAlbum(al)}
                        className="flex items-center gap-3 px-3 sm:px-4 py-2.5 cursor-pointer hover:bg-white/5 active:bg-white/10"
                      >
                        <span className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-surface-2 flex items-center justify-center">
                          {al.cover ? <Image src={al.cover} alt="" fill sizes="48px" className="object-cover" /> : <Disc3 className="w-5 h-5 text-slate-600" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-white text-sm font-semibold truncate">{al.name}</span>
                          <span className="block text-slate-500 text-xs truncate">
                            {al.artist} · {al.count} {al.count === 1 ? 'canción' : 'canciones'}
                            <OfflineCountText tracks={tracksOfAlbum(al.name, al.artist)} />
                          </span>
                        </span>
                        <GroupDownloadIcon group={{ id: `lib-album-${al.name}-${al.artist}`, title: al.name, cover: al.cover }} tracks={tracksOfAlbum(al.name, al.artist)} />
                        <button
                          onClick={(e) => (e.stopPropagation(), setToDelete(al))}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-red-300 hover:bg-red-500/10"
                          aria-label={`Quitar ${al.name}`}
                          title="Quitar el álbum"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <PlayBtn list={tracksOfAlbum(al.name, al.artist)} label={al.name} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                    {shownAlbums.map((al) => (
                      <div
                        key={`${al.name}-${al.artist}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => openAlbum(al)}
                        className="relative cursor-pointer group text-left bg-surface-1 border border-white/8 rounded-xl overflow-hidden hover:border-violet-500/30 hover:bg-surface-1 transition-all hover:-translate-y-0.5"
                      >
                        <span className="absolute top-2 right-2 z-[1]">
                          <GroupDownloadIcon overlay group={{ id: `lib-album-${al.name}-${al.artist}`, title: al.name, cover: al.cover }} tracks={tracksOfAlbum(al.name, al.artist)} />
                        </span>
                        <button
                          onClick={(e) => (e.stopPropagation(), setToDelete(al))}
                          className="absolute top-2 left-2 z-[1] w-8 h-8 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center text-white/80 hover:text-red-300"
                          aria-label={`Quitar ${al.name}`}
                          title="Quitar el álbum"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <div className="relative aspect-square bg-surface-2">
                          <span className="absolute right-2 bottom-2 z-[1]">
                            <PlayBtn overlay list={tracksOfAlbum(al.name, al.artist)} label={al.name} />
                          </span>
                          {al.cover ? (
                            <Image src={al.cover} alt={al.name} fill sizes="(max-width: 640px) 50vw, 25vw" className="object-cover group-hover:scale-105 transition-transform duration-500" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <Disc3 className="w-12 h-12 text-slate-700" />
                            </div>
                          )}
                        </div>
                        <div className="p-3">
                          <p className="text-white font-semibold text-sm truncate">{al.name}</p>
                          <p className="text-slate-500 text-xs truncate mt-0.5">{al.artist}</p>
                          <p className="text-slate-700 text-xs mt-0.5">
                            {al.count} {al.count === 1 ? 'canción' : 'canciones'}
                            <OfflineCountText tracks={tracksOfAlbum(al.name, al.artist)} />
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            {/* PLAYLISTS TAB */}
            {tab === 'albums' && !selectedArtist && !selectedAlbum && shownAlbums.length < albums.length && <div ref={moreAlbums} className="h-16" aria-hidden />}
            {tab === 'playlists' && !selectedArtist && !selectedAlbum && <PlaylistsTab view={view} />}
            {selectedArtist && <SimilarArtists name={selectedArtist} className="mt-10" />}
            {tab === 'artists' && !activeSubFilter && <div className="mt-10"><FollowedArtistsSection showEmpty /></div>}
          </>
        )}
      </div>
    </div>
  )
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
}) {
  return (
    <button
      onClick={onClick}
      role="tab"
      aria-selected={active}
      className={`shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold font-display transition-colors whitespace-nowrap ${
        active
          ? 'bg-violet-300 text-violet-950'
          : 'bg-surface-2/60 border border-white/8 text-slate-300 hover:text-white'
      }`}
    >
      {icon}
      {label}
    </button>
  )
}

function PlaylistsTab({ view }: { view: 'list' | 'grid' }) {
  const playlists = usePlaylistStore((s) => s.playlists)
  const create = usePlaylistStore((s) => s.create)
  const [name, setName] = useState('')
  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          create(name.trim() || `Mi playlist ${playlists.length + 1}`)
          setName('')
        }}
        className="flex gap-2 mb-4 max-w-md"
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre de una playlist nueva"
          aria-label="Nombre de la playlist nueva"
          maxLength={60}
          className="min-w-0 flex-1 bg-surface-1 border border-white/10 text-white placeholder-slate-600 rounded-full px-4 py-2.5 text-sm focus:outline-none focus:border-violet-500/50"
        />
        <button type="submit" className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-violet-500 text-white text-sm font-semibold">
          <Plus className="w-4 h-4" /> Crear
        </button>
      </form>
      {playlists.length === 0 ? (
        <div className="text-center py-14 border border-dashed border-white/10 rounded-xl text-slate-500 text-sm px-4">
          Crea una playlist aquí o, en cualquier canción, toca el botón <ListPlus className="inline w-4 h-4 -mt-0.5" /> (o ⋮ en el reproductor).
          <p className="mt-3 text-slate-400">¿Tenías playlists antes de reinstalar? Inicia sesión en tu cuenta (si la usabas) o recupera un respaldo:</p>
          <BackupRestore compact />
        </div>
      ) : view === 'list' ? (
        <ul className="divide-y divide-white/5 border border-white/5 rounded-xl overflow-hidden bg-obsidian">
          {playlists.map((p) => (
            <li key={p.id}>
              <Link href={`/music/playlist/${p.id}`} className="flex items-center gap-3 px-3 sm:px-4 py-2.5 hover:bg-white/5 active:bg-white/10">
                <PlaylistCover tracks={p.tracks} className="w-12 h-12 rounded-lg shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-white text-sm font-semibold truncate">{p.name}</span>
                  <span className="block text-slate-500 text-xs">
                    Playlist · {p.tracks.length} {p.tracks.length === 1 ? 'canción' : 'canciones'}
                    <OfflineCountText tracks={p.tracks} />
                  </span>
                </span>
                <GroupDownloadIcon group={{ id: p.id, title: p.name }} tracks={p.tracks} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {playlists.map((p) => (
            <Link key={p.id} href={`/music/playlist/${p.id}`} className="relative group bg-surface-1 border border-white/8 rounded-xl overflow-hidden hover:border-violet-500/30">
              <span className="absolute top-2 right-2 z-[1]">
                <GroupDownloadIcon overlay group={{ id: p.id, title: p.name }} tracks={p.tracks} />
              </span>
              <PlaylistCover tracks={p.tracks} className="aspect-square w-full" />
              <span className="block p-3">
                <span className="block text-white font-semibold text-sm truncate">{p.name}</span>
                <span className="block text-slate-500 text-xs mt-0.5">
                  {p.tracks.length} {p.tracks.length === 1 ? 'canción' : 'canciones'}
                  <OfflineCountText tracks={p.tracks} />
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

/** Basurero de una canción: el primer toque pide confirmar («¿Quitar?»), el segundo la quita */
function TrashConfirm({ onConfirm, label, overlay = false }: { onConfirm: () => void; label: string; overlay?: boolean }) {
  const [ask, setAsk] = useState(false)
  useEffect(() => {
    if (!ask) return
    const t = setTimeout(() => setAsk(false), 3500)
    return () => clearTimeout(t)
  }, [ask])
  return (
    <button
      onClick={(e) => {
        e.stopPropagation()
        e.preventDefault()
        if (ask) onConfirm()
        else setAsk(true)
      }}
      className={
        ask
          ? `h-8 px-2.5 rounded-full bg-red-500 text-white text-xs font-bold flex items-center gap-1`
          : overlay
            ? 'w-8 h-8 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center text-white/70 hover:text-red-300'
            : 'p-2 text-slate-500 hover:text-red-300 transition-colors'
      }
      aria-label={ask ? `Confirmar: quitar ${label}` : `Quitar ${label} de la biblioteca`}
      title="Quitar de la biblioteca (y borrar su descarga)"
    >
      <Trash2 className="w-4 h-4" />
      {ask && '¿Quitar?'}
    </button>
  )
}
