'use client'
import HideOptions from '@/components/HideOptions'
import { useBlockedVersion, withoutBlocked } from '@/store/blockStore'
import { cleanHistory } from '@/lib/history-cleanup'
import SwipeRow from '@/components/SwipeRow'
import QuickAccessGrid from '@/components/QuickAccessGrid'
import CollapsibleCard from '@/components/CollapsibleCard'
import { useAppFlavor } from '@/lib/app-flavor'
import LibrarySimilarArtists from '@/components/LibrarySimilarArtists'
import AlbumCardActions from '@/components/AlbumCardActions'

import { TrackStateOverlay } from '@/components/TrackState'
import FollowedArtistsSection from '@/components/FollowedArtistsSection'
import SectionSheet, { SectionTitle } from '@/components/SectionSheet'
import ArchiveInlineResults from '@/components/ArchiveInlineResults'
import ArchiveRadioSection from '@/components/ArchiveRadioSection'
import ArchiveSearchSection from '@/components/ArchiveSearchSection'
import ViewToggle, { useView } from '@/components/ViewToggle'
import { useState, useCallback, useTransition, useRef, useEffect, useMemo } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { readSession, writeSession, patchSession } from '@/lib/session-cache'
import Link from 'next/link'
import Image from 'next/image'
import { Search, X, Loader2, AlertCircle, Music2, Library, History, TvMinimalPlay, Radio as RadioIcon, Tv, ChevronLeft, ChevronRight, Play, MoreVertical, Compass } from 'lucide-react'
import MusicCard from '@/components/MusicCard'
import { useSearchSuggestions, rememberSearch } from '@/components/SearchSuggestions'
import { warmList, hoverWarm } from '@/lib/warm'
import { useMusicStore, parseTrackMeta } from '@/store/musicStore'
import type { MusicVideo, ForYouResult } from '@/lib/youtube-music'
import type { CatalogArtist, CatalogAlbum } from '@/lib/catalog'

interface SearchCache {
  videos?: MusicVideo[]
  nextPageToken?: string
  catalog?: { artists: CatalogArtist[]; albums: CatalogAlbum[]; discography?: { artist: { id: number; name: string }; albums: CatalogAlbum[] } }
}

const FOR_YOU_CACHE_KEY = 'cpn-for-you'
const FOR_YOU_TTL_MS = 6 * 60 * 60 * 1000

interface MusicSearchClientProps {
  initialVideos: MusicVideo[]
}

/** «hace 5 min», «hace 3 h», «ayer», «hace 4 días» o la fecha */
function timeAgo(t?: number) {
  if (!t) return ''
  const m = Math.floor((Date.now() - t) / 60000)
  if (m < 1) return 'ahora'
  if (m < 60) return `hace ${m} min`
  const h = Math.floor(m / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.floor(h / 24)
  if (d === 1) return 'ayer'
  if (d < 30) return `hace ${d} días`
  return new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short' })
}

export default function MusicSearchClient({ initialVideos }: MusicSearchClientProps) {
  // PulsoMusic: Videos lleva a Videos musicales y no hay TV
  const musicApp = useAppFlavor() === 'music'
  const savedCount = useMusicStore((s) => s.saved.length)
  const view = useView()
  const [query, setQuery] = useState('')
  const [videos, setVideos] = useState<MusicVideo[]>(initialVideos)
  const trending = initialVideos
  const isSearchModeRef = useRef(false)
  const [nextPageToken, setNextPageToken] = useState<string | undefined>()
  const [isSearchMode, setIsSearchMode] = useState(false)
  const [catalog, setCatalog] = useState<{ artists: CatalogArtist[]; albums: CatalogAlbum[]; discography?: { artist: { id: number; name: string }; albums: CatalogAlbum[] } } | null>(null)
  isSearchModeRef.current = isSearchMode


  const [submittedQuery, setSubmittedQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // ===== "Para ti": según lo que escuchas =====
  const history = useMusicStore((s) => s.history)
  const hasHydrated = useMusicStore((s) => s.hasHydrated)
  const [forYou, setForYou] = useState<ForYouResult | null>(null)
  const [isForYouLoading, setIsForYouLoading] = useState(false)

  // Perfil: artistas más escuchados últimamente (lo reciente pesa más) + ids recientes
  // Una vez a la semana: fuera del historial los videos que no son música (venían de PulsoTube)
  useEffect(() => {
    if (!hasHydrated) return
    const t = setTimeout(() => void cleanHistory(), 3000)
    return () => clearTimeout(t)
  }, [hasHydrated])
  // Lo oculto («No me interesa» / «No recomendar a…») no aparece en Hecho para ti
  const blockedV = useBlockedVersion()
  const [hideFor, setHideFor] = useState<{ id: string; title: string; channelTitle: string } | null>(null)
  const forYouVideos = useMemo(() => (forYou ? withoutBlocked(forYou.videos) : []), [forYou, blockedV]) // eslint-disable-line react-hooks/exhaustive-deps
  const profile = useMemo(() => {
    const recent = history.slice(0, 30)
    const score = new Map<string, number>()
    recent.forEach((h, i) => {
      const artist = h.artist || h.channelTitle
      if (!artist) return
      const weight = (h.plays || 1) * (1 + (30 - i) / 10)
      score.set(artist, (score.get(artist) ?? 0) + weight)
    })
    const artists = Array.from(score.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([a]) => a)
    return { artists, ids: recent.slice(0, 20).map((h) => h.id) }
  }, [history])
  const profileKey = profile.artists.join('|')

  useEffect(() => {
    if (!hasHydrated || !profileKey) return
    // Caché local para no gastar cuota de YouTube en cada visita
    try {
      const cached = JSON.parse(localStorage.getItem(FOR_YOU_CACHE_KEY) || 'null')
      if (cached?.key === profileKey && Date.now() - cached.at < FOR_YOU_TTL_MS && cached.data?.videos?.length) {
        setForYou(cached.data)
        return
      }
    } catch {}

    let cancelled = false
    setIsForYouLoading(true)
    const params = new URLSearchParams({ ids: profile.ids.join(',') })
    profile.artists.forEach((a) => params.append('artist', a))
    fetch(`/api/youtube/for-you?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ForYouResult | null) => {
        if (cancelled || !data?.videos?.length) return
        setForYou(data)
        try {
          localStorage.setItem(FOR_YOU_CACHE_KEY, JSON.stringify({ key: profileKey, at: Date.now(), data }))
        } catch {}
      })
      .catch(() => {})
      .finally(() => !cancelled && setIsForYouLoading(false))
    return () => {
      cancelled = true
    }
    // profile.ids cambia con cada canción; solo recalculamos cuando cambian tus artistas
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasHydrated, profileKey])

  const play = useMusicStore((s) => s.play)
  const recent = useMemo(() => history.slice(0, 6), [history])
  // Ventana abierta con el contenido completo de una sección (al tocar su título o «Ver todo»)
  const [sheet, setSheet] = useState<null | 'recent' | 'foryou'>(null)
  const closeSheet = useCallback(() => setSheet(null), [])
  const carouselRef = useRef<HTMLDivElement>(null)
  const scrollCarousel = (dir: 1 | -1) =>
    carouselRef.current?.scrollBy({ left: dir * carouselRef.current.clientWidth * 0.8, behavior: 'smooth' })

  // Saludo según la hora (se calcula en el cliente para evitar desajustes de hidratación)
  const [greeting, setGreeting] = useState<{ title: string; session: string } | null>(null)
  useEffect(() => {
    const h = new Date().getHours()
    setGreeting(
      h >= 5 && h < 12
        ? { title: 'Buenos días', session: 'Sesión matutina' }
        : h >= 12 && h < 19
          ? { title: 'Buenas tardes', session: 'Sesión de tarde' }
          : { title: 'Buenas noches', session: 'Sesión nocturna' }
    )
  }, [])
  const forYouSubtitle = forYou
    ? [...forYou.genres.map((g) => g.charAt(0).toUpperCase() + g.slice(1)), ...forYou.artists].slice(0, 4).join(' · ')
    : ''

  const router = useRouter()
  const lastSearchedRef = useRef('')

  const runSearch = useCallback(
    (raw: string) => {
      const q = raw.trim()
      if (!q) return

      setError(null)
      setSubmittedQuery(q)
      lastSearchedRef.current = q
      // La búsqueda queda en la dirección (/music?q=…): al volver atrás se recupera
      if (new URLSearchParams(window.location.search).get('q') !== q) {
        router.replace(`/music?q=${encodeURIComponent(q)}`, { scroll: false })
      }

      // Música busca primero artistas y álbumes completos (YouTube), luego canciones de YouTube y
      // al final Internet Archive y música libre.
      setVideos([])
      setNextPageToken(undefined)
      setIsSearchMode(true)
      inputRef.current?.blur()
      const cacheKey = `music:${q.toLowerCase()}`
      const cached = readSession<SearchCache>(cacheKey)
      if (cached?.catalog) {
        setCatalog(cached.catalog)
        if (cached.videos?.length) {
          setVideos(cached.videos)
          setNextPageToken(cached.nextPageToken)
          return
        }
      }
      setCatalog(null)
      // Canciones de YouTube (después de artistas y álbumes)
      fetch(`/api/youtube/music?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { videos?: MusicVideo[]; nextPageToken?: string } | null) => {
          if (!d?.videos || lastSearchedRef.current !== q) return
          setVideos(d.videos)
          setNextPageToken(d.nextPageToken)
          patchSession<SearchCache>(cacheKey, { videos: d.videos, nextPageToken: d.nextPageToken })
        })
        .catch(() => {})
      fetch(`/api/catalog/search?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { artists: CatalogArtist[]; albums: CatalogAlbum[]; discography?: { artist: { id: number; name: string }; albums: CatalogAlbum[] } } | null) => {
          if (!d) return
          setCatalog(d)
          patchSession<SearchCache>(cacheKey, { catalog: d })
        })
        .catch(() => {})
    },
    [router]
  )

  // Como Spotify: apenas aparecen los resultados, la app prepara el comienzo de los primeros
  useEffect(() => {
    if (isSearchMode && videos.length) warmList(videos, 4)
  }, [isSearchMode, videos])

  // Búsqueda desde la barra superior (/music?q=...)
  const searchParams = useSearchParams()
  const urlQuery = searchParams.get('q') || ''
  // «Buscar» del menú lateral: el cursor queda en el buscador
  const wantsSearch = searchParams.get('buscar') === '1'
  useEffect(() => {
    if (!wantsSearch) return
    window.scrollTo({ top: 0 })
    setTimeout(() => inputRef.current?.focus(), 50)
  }, [wantsSearch])
  useEffect(() => {
    if (!urlQuery || urlQuery === lastSearchedRef.current) return
    setQuery(urlQuery)
    runSearch(urlQuery)
  }, [urlQuery, runSearch])

  const handleLoadMore = useCallback(async () => {
    if (!nextPageToken || isLoadingMore) return
    setIsLoadingMore(true)
    setError(null)

    try {
      const params = new URLSearchParams({ q: submittedQuery, pageToken: nextPageToken })
      const res = await fetch(`/api/youtube/music?${params.toString()}`)
      if (!res.ok) throw new Error(`Error ${res.status}`)
      const data = (await res.json()) as { videos: MusicVideo[]; nextPageToken?: string }
      setVideos((prev) => {
        const all = [...prev, ...data.videos]
        writeSession<SearchCache>(`music:${submittedQuery.toLowerCase()}`, {
          ...(readSession<SearchCache>(`music:${submittedQuery.toLowerCase()}`) ?? {}),
          videos: all,
          nextPageToken: data.nextPageToken,
        })
        return all
      })
      setNextPageToken(data.nextPageToken)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setIsLoadingMore(false)
    }
  }, [nextPageToken, isLoadingMore, submittedQuery])

  const handleClear = useCallback(() => {
    setQuery('')
    setIsSearchMode(false)
    setVideos(trending)
    setError(null)
    setNextPageToken(undefined)
    setSubmittedQuery('')
    setCatalog(null)
    lastSearchedRef.current = ''
    router.replace('/music', { scroll: false })
    inputRef.current?.focus()
  }, [trending, router])

  const chip =
    'shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[13px] font-semibold font-display transition-colors'
  const chipIdle = `${chip} bg-surface-2/60 border border-white/8 text-slate-300 hover:text-white`

  return (
    <div className="pt-20 bg-obsidian pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Saludo */}
        <div className="flex items-start justify-between gap-4 mb-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-emerald-400 text-[11px] font-bold uppercase tracking-[0.08em] font-display h-4">
              {greeting && (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
                  {greeting.session}
                </>
              )}
            </p>
            <h1 className="text-[32px] leading-[38px] sm:text-[40px] sm:leading-[48px] font-extrabold text-white mt-1">
              {greeting?.title ?? '\u00a0'}
            </h1>
          </div>
          <Link
            href="/music/library"
            className="shrink-0 w-12 h-12 rounded-full bg-surface-2 border border-white/8 flex items-center justify-center text-slate-300 hover:text-white transition-colors"
            aria-label="Historial y biblioteca"
            title="Historial y biblioteca"
          >
            <History className="w-5 h-5" />
          </Link>
        </div>

        {/* Chips de sección */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 mb-4 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]">
          <span className={`${chip} bg-violet-300 text-violet-950`}>
            <Music2 className="w-3.5 h-3.5" /> Música
          </span>
          <Link href={musicApp ? '/music/videos' : '/peliculas?tab=cine'} className={chipIdle}>
            <TvMinimalPlay className="w-3.5 h-3.5 text-violet-300" /> Videos
          </Link>
          <Link href="/music/explorar" className={chipIdle}>
            <Compass className="w-3.5 h-3.5 text-violet-300" /> Explorar
          </Link>
          <Link href="/radio" className={chipIdle}>
            <RadioIcon className="w-3.5 h-3.5 text-emerald-400" /> Radio
          </Link>
          {!musicApp && (
            <Link href="/tv" className={chipIdle}>
              <Tv className="w-3.5 h-3.5 text-violet-300" /> TV
            </Link>
          )}
          <Link href="/music/library" className={chipIdle}>
            <Library className="w-3.5 h-3.5 text-emerald-400" /> Biblioteca
            {savedCount > 0 && <span className="text-xs text-slate-500">{savedCount}</span>}
          </Link>
        </div>

        {/* (La búsqueda se hace con la lupa de arriba: /music?q=…) */}

        {/* Error (sin mensajes técnicos) */}
        {error && (
          <div className="mb-8 flex items-start gap-3 bg-surface-1 border border-white/8 text-slate-300 rounded-xl px-5 py-4">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-violet-300" />
            <div>
              <p className="font-semibold text-sm text-white">No pudimos buscar en este momento</p>
              <p className="text-xs text-slate-400 mt-0.5">Intenta de nuevo en unos minutos o con otras palabras.</p>
            </div>
          </div>
        )}

        {isSearchMode || isPending ? (
          /* ===== Resultados de búsqueda ===== */
          <section>
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-white font-bold text-[22px] leading-7 min-w-0 truncate">
                {isPending ? 'Buscando...' : <>Resultados: <span className="text-violet-300">&ldquo;{submittedQuery}&rdquo;</span></>}
              </h2>
              <span className="ml-auto">
                <ViewToggle compact />
              </span>
              {isSearchMode && (
                <button
                  onClick={handleClear}
                  className="shrink-0 inline-flex items-center gap-1.5 text-slate-400 hover:text-white text-sm px-3 py-1.5 rounded-full border border-white/8"
                >
                  <X className="w-3.5 h-3.5" /> Limpiar
                </button>
              )}
            </div>
            {/* Mejor resultado (como en Spotify): el artista si es lo buscado; si no, la primera canción */}
            {isSearchMode && (() => {
              const n = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
              const q = n(submittedQuery)
              const a = catalog?.artists[0]
              const an = a ? n(a.name) : ''
              const isArtist = !!a && !!an && (an === q || (q.startsWith(an) && an.length >= q.length * 0.6) || (an.startsWith(q) && q.length >= an.length * 0.6))
              const song = videos[0]
              if (!isArtist && !song) return null
              return (
                <div className="mb-7">
                  <h3 className="text-slate-400 text-xs font-bold uppercase tracking-[0.08em] font-display mb-3">Mejor resultado</h3>
                  {isArtist && a ? (
                    <Link href={`/music/artist/${a.id}`} className="group flex items-center gap-4 rounded-2xl bg-surface-1 border border-white/8 p-4 hover:bg-surface-2/70 transition-colors">
                      <span className="relative w-24 h-24 rounded-full overflow-hidden bg-surface-2 shrink-0 shadow-lg">
                        {a.picture && <Image src={a.picture} alt={a.name} fill sizes="96px" className="object-cover" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-white text-2xl font-black font-display truncate group-hover:text-violet-200">{a.name}</span>
                        <span className="mt-1 inline-block rounded-full bg-black/40 px-2.5 py-0.5 text-xs font-semibold text-slate-200">Artista</span>
                      </span>
                    </Link>
                  ) : song ? (
                    <button {...hoverWarm(song)} onClick={() => play(videos, 0)} className="group w-full flex items-center gap-4 rounded-2xl bg-surface-1 border border-white/8 p-4 text-left hover:bg-surface-2/70 transition-colors">
                      <span className="relative w-24 h-24 rounded-xl overflow-hidden bg-surface-2 shrink-0 shadow-lg">
                        {song.thumbnail && <Image src={song.thumbnail} alt="" fill sizes="96px" className="object-cover" />}
                        <TrackStateOverlay id={song.id} size="sm" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-white text-xl font-black font-display leading-tight line-clamp-2 group-hover:text-violet-200">{song.title.replace(/^[^-–]+[-–]\s*/, '') || song.title}</span>
                        <span className="block text-slate-400 text-sm truncate mt-1">
                          Canción · {song.channelTitle}
                          {song.viewCount ? ` · ${song.viewCount} reproducciones` : ''}
                        </span>
                      </span>
                      <span className="w-12 h-12 rounded-full bg-violet-400 text-violet-950 flex items-center justify-center shrink-0 shadow-lg group-hover:scale-105 transition-transform">
                        <Play className="w-5 h-5 fill-violet-950 ml-0.5" />
                      </span>
                    </button>
                  ) : null}
                </div>
              )
            })()}
            {/* Artistas y álbumes (como en Spotify) */}
            {catalog && catalog.artists.length > 0 && (
              <div className="mb-7">
                <h3 className="text-slate-400 text-xs font-bold uppercase tracking-[0.08em] font-display mb-3">Artistas</h3>
                <div className="flex gap-4 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]">
                  {catalog.artists.map((a) => (
                    <Link key={a.id} href={`/music/artist/${a.id}`} className="group shrink-0 w-24 text-center">
                      <div className="relative w-24 h-24 rounded-full overflow-hidden bg-surface-2 border border-white/8">
                        {a.picture && <Image src={a.picture} alt={a.name} fill sizes="96px" className="object-cover group-hover:scale-105 transition-transform duration-500" />}
                      </div>
                      <p className="text-white text-xs font-semibold mt-2 line-clamp-2 group-hover:text-violet-300">{a.name}</p>
                    </Link>
                  ))}
                </div>
              </div>
            )}
            {/* Se buscó un artista: su discografía ordenada (como en Spotify) */}
            {catalog?.discography ? (
              <>
                {(
                  [
                    ['album', `Álbumes de ${catalog.discography.artist.name}`],
                    ['ep', 'EP'],
                    ['single', 'Sencillos'],
                    ['compile', 'Recopilaciones'],
                  ] as const
                ).map(([type, title]) => {
                  const list = catalog.discography!.albums.filter((a) => (a.type || 'album') === type)
                  if (!list.length) return null
                  return (
                    <div key={type} className="mb-7">
                      <div className="mb-3 flex items-center gap-3">
                        <h3 className="flex-1 text-slate-400 text-xs font-bold uppercase tracking-[0.08em] font-display">
                          {title} <span className="text-slate-600">· {list.length}</span>
                        </h3>
                        {type === 'album' && (
                          <Link href={`/music/artist/${catalog.discography!.artist.id}#discografia`} className="text-xs font-semibold text-slate-300">
                            Discografía completa
                          </Link>
                        )}
                      </div>
                      <AlbumScroller albums={list} />
                    </div>
                  )
                })}
              </>
            ) : (
              catalog &&
              catalog.albums.length > 0 && (
                <div className="mb-8">
                  <h3 className="text-slate-400 text-xs font-bold uppercase tracking-[0.08em] font-display mb-3">Álbumes completos</h3>
                  <AlbumScroller albums={catalog.albums} />
                </div>
              )
            )}
            {/* Canciones de YouTube */}
            {videos.length > 0 && (
              <div className="mb-8">
                <h3 className="text-slate-400 text-xs font-bold uppercase tracking-[0.08em] font-display mb-3">Canciones</h3>
                <ul className="divide-y divide-white/5 border border-white/5 rounded-xl overflow-hidden bg-obsidian">
                  {videos.map((v, i) => (
                    <li key={v.id}>
                      <SwipeRow track={v}>
                      <button {...hoverWarm(v)} onClick={() => play(videos, i)} className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-white/5 active:bg-white/10">
                        <span className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-surface-2">
                          {v.thumbnail && <Image src={v.thumbnail} alt="" fill sizes="48px" className="object-cover" />}
                          <TrackStateOverlay id={v.id} size="sm" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-white text-sm font-semibold truncate">{v.title.replace(/^[^-–]+[-–]\s*/, '') || v.title}</span>
                          <span className="block text-slate-500 text-xs truncate">
                            {v.channelTitle}
                            {v.viewCount ? ` · ${v.viewCount} reproducciones` : ''}
                          </span>
                        </span>
                        <Play className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                      </SwipeRow>
                    </li>
                  ))}
                </ul>
                {nextPageToken && (
                  <button onClick={handleLoadMore} disabled={isLoadingMore} className="mt-3 w-full py-2.5 rounded-full border border-white/10 text-slate-300 text-sm font-semibold">
                    {isLoadingMore ? 'Cargando…' : 'Ver más canciones'}
                  </button>
                )}
              </div>
            )}
            {/* Después: Internet Archive y música libre */}
            {isSearchMode && <ArchiveInlineResults query={submittedQuery} />}
            {isSearchMode && <ArchiveInlineResults query={submittedQuery} scope="free" />}
            {/* Los videos de YouTube están en la sección Videos */}
            {isSearchMode && (
              <Link
                href={`/cine?q=${encodeURIComponent(submittedQuery)}&lang=todo`}
                className="mt-2 flex items-center gap-3 rounded-2xl bg-surface-1 border border-white/8 p-4 hover:border-violet-500/40"
              >
                <TvMinimalPlay className="w-6 h-6 text-violet-300 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-white text-sm font-semibold">Ver videos de «{submittedQuery}»</span>
                  <span className="block text-slate-500 text-xs">Videoclips y conciertos de YouTube, en la sección Videos</span>
                </span>
                <ChevronRight className="w-4 h-4 text-slate-500" />
              </Link>
            )}
          </section>
        ) : (
          <>
            {/* Accesos rápidos (como en Spotify): me gusta, playlists, artistas y discos */}
            <QuickAccessGrid />

            {/* ===== Escuchado recientemente ===== */}
            {hasHydrated && recent.length > 0 && (
              <section className="mb-10">
                <div className="flex items-center justify-between mb-4">
                  <SectionTitle onOpen={() => setSheet('recent')}>Escuchado recientemente</SectionTitle>
                  <button
                    onClick={() => setSheet('recent')}
                    className="text-violet-300 hover:text-violet-200 text-xs font-bold uppercase tracking-[0.04em] font-display"
                  >
                    Ver todo
                  </button>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {recent.map((track, idx) => (
                    <button
                      key={track.id}
                      onClick={() => play(recent, idx)}
                      className="group flex items-center gap-3 bg-surface-2/70 hover:bg-surface-2 border border-white/5 rounded-xl p-2 text-left transition-colors shadow-rim min-w-0"
                    >
                      <div className="relative w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-surface-1">
                        {track.thumbnail && (
                          <Image src={track.thumbnail} alt="" fill sizes="56px" className="object-cover" />
                        )}
                        <TrackStateOverlay id={track.id} size="sm" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-white text-sm font-semibold font-display truncate">
                          {/* "Artista - Canción" → solo la canción; el artista va debajo */}
                          {track.title.replace(/^[^-–]+[-–]\s*/, '') || track.title}
                        </p>
                        <p className="text-slate-400 text-xs truncate mt-0.5">{track.artist || track.channelTitle}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* ===== Novedades de tus artistas ===== */}
            <FollowedArtistsSection />

            {/* ===== Hecho para ti ===== */}
            {(forYou || isForYouLoading) && (
              <section className="mb-10">
                <div className="flex items-end justify-between gap-3 mb-4">
                  <div className="min-w-0">
                    <SectionTitle onOpen={() => setSheet('foryou')}>Hecho para ti</SectionTitle>
                    <p className="text-slate-400 text-sm truncate">
                      {forYouSubtitle ? `Según lo que escuchas: ${forYouSubtitle}` : 'Según lo que escuchas'}
                    </p>
                  </div>
                  <div className="hidden sm:flex gap-2 shrink-0">
                    <button
                      onClick={() => scrollCarousel(-1)}
                      className="w-11 h-11 rounded-full bg-surface-2 border border-white/8 flex items-center justify-center text-slate-300 hover:text-white"
                      aria-label="Anterior"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => scrollCarousel(1)}
                      className="w-11 h-11 rounded-full bg-surface-2 border border-white/8 flex items-center justify-center text-slate-300 hover:text-white"
                      aria-label="Siguiente"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </div>
                </div>
                <div
                  ref={carouselRef}
                  className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]"
                >
                  {forYou
                    ? forYouVideos.map((video, index) => (
                        <div key={video.id} className="relative snap-start shrink-0 w-[78%] sm:w-80">
                        <button
                          onClick={() => play(forYouVideos, index)}
                          className="group relative w-full aspect-[16/10] rounded-2xl overflow-hidden bg-surface-2 text-left block"
                        >
                          {video.thumbnail && (
                            <Image
                              src={video.thumbnail}
                              alt=""
                              fill
                              sizes="(max-width: 640px) 80vw, 320px"
                              className="object-cover group-hover:scale-105 transition-transform duration-500"
                            />
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                          <TrackStateOverlay id={video.id} />
                          <div className="absolute left-3 right-14 bottom-3">
                            <p className="text-white font-bold font-display text-base leading-tight line-clamp-2">{video.title}</p>
                            <p className="text-slate-300 text-xs truncate mt-1">{video.channelTitle}</p>
                          </div>
                          <span className="absolute right-3 bottom-3 w-10 h-10 rounded-full cpn-play bg-violet-500 shadow-glow flex items-center justify-center">
                            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                          </span>
                        </button>
                        {/* ⋮: no me interesa este video / no recomendar al artista */}
                        <button
                          onClick={() => setHideFor({ id: video.id, title: video.title, channelTitle: video.channelTitle })}
                          className="absolute right-2 top-2 w-9 h-9 rounded-full bg-black/55 backdrop-blur-sm text-white flex items-center justify-center"
                          aria-label="Opciones: no me interesa o no recomendar al artista"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                        </div>
                      ))
                    : Array.from({ length: 3 }).map((_, i) => (
                        <div key={i} className="shrink-0 w-[78%] sm:w-80 aspect-[16/10] rounded-2xl bg-surface-2 animate-pulse" />
                      ))}
                </div>
              </section>
            )}

            {/* Ventanas con todo lo de una sección */}
            {sheet === 'recent' && (
              <SectionSheet
                title="Escuchado recientemente"
                subtitle={`${history.length} ${history.length === 1 ? 'canción' : 'canciones'}, de la más reciente a la más antigua`}
                onClose={closeSheet}
                action={
                  history.length > 0 && (
                    <button onClick={() => play(history, 0)} className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white text-black px-3.5 py-2 text-xs font-bold">
                      <Play className="w-3.5 h-3.5 fill-black" /> Reproducir
                    </button>
                  )
                }
              >
                <ol className="divide-y divide-white/5">
                  {history.map((track, idx) => (
                    <li key={`${track.id}-${idx}`}>
                      <SwipeRow track={track} bg="bg-surface-1" onRemove={() => useMusicStore.getState().removeFromHistory(track.id)} removeLabel="Quitar">
                      <button onClick={() => play(history, idx)} {...hoverWarm(track)} className="w-full flex items-center gap-3 py-2 text-left group">
                        <span className="w-6 text-right text-slate-500 text-sm tabular-nums shrink-0">{idx + 1}</span>
                        <span className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-surface-2">
                          {track.thumbnail && <Image src={track.thumbnail} alt="" fill sizes="48px" className="object-cover" />}
                          <TrackStateOverlay id={track.id} size="sm" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-white text-sm font-semibold truncate group-hover:text-violet-300">{track.title.replace(/^[^-–]+[-–]\s*/, '') || track.title}</span>
                          <span className="block text-slate-400 text-xs truncate">{track.artist || track.channelTitle}</span>
                        </span>
                        <span className="shrink-0 text-right text-[11px] text-slate-500 leading-tight">
                          {timeAgo(track.playedAt)}
                          {track.plays > 1 && <span className="block">{track.plays} veces</span>}
                        </span>
                      </button>
                      </SwipeRow>
                    </li>
                  ))}
                </ol>
              </SectionSheet>
            )}
            {hideFor && (
              <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Opciones del video">
                <button className="absolute inset-0 bg-black/60" onClick={() => setHideFor(null)} aria-label="Cerrar" />
                <div className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-surface-1 border border-white/10 pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
                  <div className="px-5 pb-2">
                    <p className="text-white font-semibold line-clamp-2">{hideFor.title}</p>
                    <p className="text-slate-400 text-sm truncate">{hideFor.channelTitle}</p>
                  </div>
                  <HideOptions track={hideFor} artist={parseTrackMeta(hideFor as never).artist || hideFor.channelTitle} kind="video" onDone={() => setHideFor(null)} />
                </div>
              </div>
            )}
            {sheet === 'foryou' && forYou && (
              <SectionSheet
                title="Hecho para ti"
                subtitle={forYouSubtitle ? `Según lo que escuchas: ${forYouSubtitle}` : 'Según lo que escuchas'}
                onClose={closeSheet}
                action={
                  <button onClick={() => play(forYouVideos, 0)} className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white text-black px-3.5 py-2 text-xs font-bold">
                    <Play className="w-3.5 h-3.5 fill-black" /> Reproducir
                  </button>
                }
              >
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {forYouVideos.map((video, index) => (
                    <div key={video.id} className="relative min-w-0">
                    <button onClick={() => play(forYouVideos, index)} className="group text-left min-w-0 w-full">
                      <span className="relative block aspect-video rounded-xl overflow-hidden bg-surface-2">
                        {video.thumbnail && <Image src={video.thumbnail} alt="" fill sizes="(max-width: 640px) 45vw, 240px" className="object-cover group-hover:scale-105 transition-transform duration-500" />}
                        <TrackStateOverlay id={video.id} />
                      </span>
                      <span className="block text-white text-sm font-semibold leading-tight line-clamp-2 mt-1.5 group-hover:text-violet-300">{video.title}</span>
                      <span className="block text-slate-400 text-xs truncate pr-8">{video.channelTitle}</span>
                    </button>
                    <button
                      onClick={() => setHideFor({ id: video.id, title: video.title, channelTitle: video.channelTitle })}
                      className="absolute right-0 bottom-0 w-8 h-8 flex items-center justify-center text-slate-400"
                      aria-label="Opciones: no me interesa o no recomendar al artista"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                    </div>
                  ))}
                </div>
              </SectionSheet>
            )}

            {/* ===== Artistas similares a los de tu biblioteca (antes: Tendencias) ===== */}
            <LibrarySimilarArtists />

            {/* ===== Internet Archive y música libre: tarjetas que se despliegan (no ocupan pantalla) ===== */}
            <div className="mb-10 space-y-3">
              <CollapsibleCard id="music-archive" icon={<RadioIcon className="w-4 h-4 text-amber-400" />} title="Internet Archive" desc="Radios por género y buscador de discos y conciertos libres">
                <ArchiveRadioSection />
                <ArchiveSearchSection />
              </CollapsibleCard>
              <CollapsibleCard id="music-free" icon={<Library className="w-4 h-4 text-rose-400" />} title="Música libre" desc="Jamendo y Free Music Archive: artistas independientes (Creative Commons)">
                <ArchiveSearchSection variant="free" />
              </CollapsibleCard>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="bg-surface-1 border border-white/8 rounded-xl overflow-hidden animate-pulse">
          <div className="aspect-video bg-surface-2" />
          <div className="p-3 space-y-2">
            <div className="h-3 bg-surface-2 rounded w-full" />
            <div className="h-3 bg-surface-2 rounded w-2/3" />
          </div>
        </div>
      ))}
    </div>
  )
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-4">
      <Music2 className="w-14 h-14 text-slate-700" />
      <p className="text-slate-500 text-base text-center">{text}</p>
    </div>
  )
}

/** Fila de álbumes que se desliza (portada, nombre, artista y año) */
function AlbumScroller({ albums }: { albums: CatalogAlbum[] }) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 snap-x [scrollbar-width:none]">
      {albums.map((a) => (
        <Link key={a.id} href={`/music/album/${a.id}`} className="group shrink-0 w-36 sm:w-40 snap-start">
          <div className="relative aspect-square rounded-xl overflow-hidden bg-surface-2 border border-white/8">
            {a.cover && <Image src={a.cover} alt={a.title} fill sizes="160px" className="object-cover group-hover:scale-105 transition-transform duration-500" />}
            <AlbumCardActions album={a} />
          </div>
          <p className="text-white text-sm font-semibold font-display leading-tight line-clamp-2 mt-2 group-hover:text-violet-300">{a.title}</p>
          <p className="text-slate-500 text-xs truncate">
            {a.artist.name}
            {a.year ? ` · ${a.year}` : ''}
          </p>
        </Link>
      ))}
    </div>
  )
}
