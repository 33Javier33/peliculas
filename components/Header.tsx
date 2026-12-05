'use client'

import ShareAppButton from '@/components/ShareAppButton'
import AccountButton from '@/components/AccountButton'
import DevicesPill from '@/components/DevicesPill'
import { useAppFlavor } from '@/lib/app-flavor'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { useState, useEffect, useRef, useCallback } from 'react'
import InstallAppButton from '@/components/InstallAppButton'
import { useSearchSuggestions, rememberSearch, type SuggestKind } from '@/components/SearchSuggestions'
import { useMusicStore } from '@/store/musicStore'
import { Radio, Clapperboard, Settings, MonitorPlay } from 'lucide-react'

export default function Header() {
  const router = useRouter()
  const pathname = usePathname()
  // PulsoMusic: solo música, videos musicales y radios (otro nombre y menú)
  const musicApp = useAppFlavor() === 'music'
  const searchParams = useSearchParams()
  const [query, setQuery] = useState('')
  const [isScrolled, setIsScrolled] = useState(false)
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const mobileInputRef = useRef<HTMLInputElement>(null)

  // La búsqueda depende de la sección: música, videos/películas de YouTube o catálogo TMDB.
  const section: 'music' | 'cine' | 'radio' | 'tv' | 'movies' =
    pathname.startsWith('/music') || pathname.startsWith('/play')
      ? 'music'
      : pathname.startsWith('/cine')
        ? 'cine'
        : pathname.startsWith('/radio')
          ? 'radio'
          : pathname.startsWith('/tv')
            ? 'tv'
            : 'movies'
  // Etiqueta de la sección actual junto a la marca (como "INTERACTIVE · MUSIC")
  // Páginas que no son de una sección (Configuración, Administración…) muestran su propio nombre
  // (antes decían «Películas» por defecto)
  const PAGE_LABELS: [string, string][] = [
    ['/configuracion', 'Configuración'],
    ['/admin', 'Administración'],
    ['/novedades', 'Novedades'],
    ['/estado', 'Estado'],
    ['/app-android', 'App Android'],
    ['/app-iphone', 'App iPhone'],
    ['/app-reloj', 'Reloj'],
    ['/app-music', 'PulsoMusic'],
    ['/pulsomusic', 'PulsoMusic'],
    ['/esferas', 'Esferas'],
    ['/escuchar', 'Escuchar'],
    ['/search', 'Búsqueda'],
    ['/music/me-gusta', 'Tus me gusta'],
    ['/music/radio', 'Radio del artista'],
    ['/music/explorar', 'Explorar'],
    ['/music/deezer', 'Playlist'],
    ['/tube', 'PulsoTube'],
    ['/music/sobre', 'Sobre la canción'],
    ['/privacidad', 'Privacidad'],
    ['/music/comunidad', 'Comunidad'],
    ['/music/convertir', 'Convertir'],
    ['/music/bio', 'Historia'],
    ['/music/artist', 'Artista'],
    ['/music/archive-artist', 'Artista'],
    ['/music/album', 'Álbum'],
    ['/music/archive', 'Disco'],
    ['/music/playlist', 'Playlist'],
    ['/music/nts', 'NTS Radio'],
    ['/movie', 'Película'],
  ]
  const pageLabel = PAGE_LABELS.find(([p]) => pathname === p || pathname.startsWith(p + '/'))?.[1]
  const sectionLabel =
    pathname === '/music/library'
      ? 'Biblioteca'
      : pathname === '/music/videos' || pathname === '/music/feed'
        ? 'Videos'
      : pageLabel ?? { music: 'Music', cine: 'Videos', radio: 'Radio', tv: 'TV', movies: pathname === '/' ? 'Inicio' : 'Películas' }[section]
  const isMusicPlaying = useMusicStore((s) => s.hasHydrated && s.isVisible && s.isPlaying)
  // En la Biblioteca se busca en la Biblioteca (no se cambia de sección)
  const inLibrary = pathname === '/music/library'
  const searchTarget = inLibrary ? '/music/library' : { music: '/music', cine: '/cine', radio: '/radio', tv: '/tv', movies: '/search' }[section]
  const searchPlaceholder = inLibrary ? 'Buscar en tu biblioteca...' : {
    music: 'Buscar música, artistas...',
    cine: 'Buscar videos y películas...',
    radio: 'Buscar emisoras...',
    tv: 'Buscar canales...',
    movies: 'Buscar películas...',
  }[section]

  useEffect(() => {
    if (pathname === searchTarget) {
      setQuery(searchParams.get('q') || '')
    } else {
      setQuery('')
    }
  }, [pathname, searchParams, searchTarget])

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 20)
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    if (isMobileSearchOpen) {
      setTimeout(() => mobileInputRef.current?.focus(), 100)
    }
  }, [isMobileSearchOpen])

  const handleSearch = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      const trimmed = query.trim()
      if (!trimmed) return
      setIsMobileSearchOpen(false)
      rememberSearch(suggestKind, trimmed)
      router.push(`${searchTarget}?q=${encodeURIComponent(trimmed)}`)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, router, searchTarget]
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape') {
        setQuery('')
        setIsMobileSearchOpen(false)
        inputRef.current?.blur()
        mobileInputRef.current?.blur()
      }
    },
    []
  )

  // Sugerencias según la sección (en TV el filtro de canales ya es instantáneo)
  const suggestKind: SuggestKind = (inLibrary ? 'library' : { music: 'music', cine: 'video', radio: 'radio', tv: 'video', movies: 'movies' }[section]) as SuggestKind
  const goTo = (s: string) => {
    setQuery(s)
    setIsMobileSearchOpen(false)
    inputRef.current?.blur()
    mobileInputRef.current?.blur()
    router.push(`${searchTarget}?q=${encodeURIComponent(s)}`)
  }
  const desktopSuggest = useSearchSuggestions({
    kind: suggestKind,
    value: query,
    onChange: setQuery,
    onPick: goTo,
    onKeyDown: handleKeyDown,
    enabled: section !== 'tv' && !inLibrary,
  })
  const mobileSuggest = useSearchSuggestions({
    kind: suggestKind,
    value: query,
    onChange: setQuery,
    onPick: goTo,
    onKeyDown: handleKeyDown,
    enabled: section !== 'tv' && !inLibrary,
  })

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isScrolled
          ? 'bg-obsidian/[0.98] sm:bg-obsidian/95 sm:backdrop-blur-md shadow-lg shadow-black/30 border-b border-white/8'
          : 'bg-gradient-to-b from-obsidian/80 to-transparent lg:bg-none lg:bg-obsidian'
      }`}
    >
      <div className="max-w-7xl lg:max-w-none mx-auto px-4 sm:px-6 lg:px-5">
        <div className="flex items-center justify-between h-16 gap-2 sm:gap-4">
          <Link
            href={musicApp ? '/music' : '/'}
            className="flex items-center gap-2 min-w-0 group"
            aria-label={musicApp ? 'PulsoMusic - Música' : 'PulsoMedia - Inicio'}
          >
            <Image
              src="/brand/logo-mark.png"
              alt="PulsoMedia"
              width={40}
              height={40}
              priority
              className="cpn-logo-media w-10 h-10 shrink-0 rounded-xl shadow-md shadow-cyan-400/20 group-hover:scale-105 transition-transform duration-200"
            />
            {/* PulsoMusic: su propio ícono */}
            <Image
              src="/brand/logo-music.png"
              alt="PulsoMusic"
              width={40}
              height={40}
              priority
              className="cpn-logo-music w-10 h-10 shrink-0 rounded-xl shadow-md shadow-pink-500/25 group-hover:scale-105 transition-transform duration-200"
            />
            <div className="flex flex-col leading-none min-w-0 overflow-hidden">
              <span className="flex items-baseline gap-1.5">
                <span className="font-bold text-sm leading-tight whitespace-nowrap">
                  <span className="text-cyan-300 drop-shadow-[0_0_6px_rgba(34,211,238,0.55)]">Pulso</span>
                  <span className="text-white">
                    <span className="cpn-brand-media">Media</span>
                    <span className="cpn-brand-music">Music</span>
                  </span>
                </span>
                {/* Versión de la app (para saber si ya llegó la última) */}
                <span className="hidden min-[400px]:inline text-[9px] font-semibold text-slate-500 tabular-nums">v{process.env.NEXT_PUBLIC_APP_VERSION}</span>
              </span>
              <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.15em] sm:tracking-[0.2em] whitespace-nowrap">
                {/* En teléfonos angostos solo la sección (si no, se cortaba) */}
                <span className="text-violet-300 font-bold">{sectionLabel}</span>
                {isMusicPlaying && (
                  <span className="flex items-end gap-[2px] h-2.5" aria-label="Reproduciendo música">
                    <span className="w-[2px] h-1.5 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-[2px] h-2.5 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-[2px] h-2 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                  </span>
                )}
              </span>
            </div>
          </Link>

          <form
            onSubmit={handleSearch}
            className="hidden md:flex flex-1 max-w-xl lg:max-w-2xl lg:mx-auto items-center"
            role="search"
          >
            <div className="relative w-full">
              <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                <svg
                  className="w-4 h-4 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>
              </div>
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="w-full bg-surface-1 border border-white/8 text-white placeholder-slate-500 rounded-full pl-10 pr-10 py-2.5 text-sm focus:outline-none focus:border-violet-400/70 focus:bg-surface-1 focus:ring-2 focus:ring-violet-400/20 transition-all duration-200"
                {...desktopSuggest.inputProps}
              />
              {desktopSuggest.dropdown}
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    inputRef.current?.focus()
                  }}
                  className="absolute inset-y-0 right-3 flex items-center text-slate-400 hover:text-white transition-colors"
                  aria-label="Limpiar búsqueda"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              )}
            </div>
          </form>

          <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
            <InstallAppButton />
            <ShareAppButton compact />
            <Link
              href="/configuracion"
              className={`p-2 rounded-lg transition-all duration-200 ${pathname === '/configuracion' ? 'text-white bg-violet-500/30' : 'text-slate-400 hover:text-white hover:bg-surface-1'}`}
              aria-label="Configuración"
              title="Configuración"
            >
              <Settings className="w-5 h-5" />
            </Link>
            {/* Cuenta (respaldo de la biblioteca): en todas las pantallas, también en el computador */}
            <DevicesPill />
            <AccountButton />
            <button
              onClick={() => setIsMobileSearchOpen(true)}
              className="md:hidden p-2 text-slate-400 hover:text-white hover:bg-surface-1 rounded-lg transition-all duration-200"
              aria-label="Abrir búsqueda"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </button>

            {!musicApp && <Link
              href="/"
              title="Inicio"
              aria-label="Inicio"
              className="hidden sm:inline-flex lg:hidden items-center gap-1.5 text-slate-400 hover:text-white text-sm font-medium transition-colors duration-200 px-3 py-2 rounded-lg hover:bg-surface-1"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
                />
              </svg>
              <span className="hidden xl:inline">Inicio</span>
            </Link>}
            {!musicApp && <Link
              href="/peliculas"
              title="Películas"
              aria-label="Películas"
              className="hidden sm:inline-flex lg:hidden items-center gap-1.5 text-slate-400 hover:text-violet-400 text-sm font-medium transition-colors duration-200 px-3 py-2 rounded-lg hover:bg-violet-500/10"
            >
              <Clapperboard className="w-4 h-4" />
              <span className="hidden xl:inline">Películas</span>
            </Link>}
            {!musicApp && <Link
              href="/tube"
              title="PulsoTube"
              aria-label="PulsoTube"
              className="hidden sm:inline-flex lg:hidden items-center gap-1.5 text-slate-400 hover:text-violet-400 text-sm font-medium transition-colors duration-200 px-3 py-2 rounded-lg hover:bg-violet-500/10"
            >
              <MonitorPlay className="w-4 h-4" />
              <span className="hidden xl:inline">PulsoTube</span>
            </Link>}
            <Link
              href="/music"
              title="Music"
              aria-label="Music"
              className="hidden sm:inline-flex lg:hidden items-center gap-1.5 text-slate-400 hover:text-violet-400 text-sm font-medium transition-colors duration-200 px-3 py-2 rounded-lg hover:bg-violet-500/10"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
              </svg>
              <span className="hidden xl:inline">Music</span>
            </Link>
            {musicApp && (
              <Link
                href="/music/feed"
                title="Videos para ti"
                aria-label="Videos para ti"
                className="hidden sm:inline-flex lg:hidden items-center gap-1.5 text-slate-400 hover:text-violet-400 text-sm font-medium transition-colors duration-200 px-3 py-2 rounded-lg hover:bg-violet-500/10"
              >
                <MonitorPlay className="w-4 h-4" />
                <span className="hidden xl:inline">Videos</span>
              </Link>
            )}
            <Link
              href="/radio"
              title="En vivo"
              aria-label="En vivo"
              className="hidden sm:inline-flex lg:hidden items-center gap-1.5 text-slate-400 hover:text-violet-400 text-sm font-medium transition-colors duration-200 px-3 py-2 rounded-lg hover:bg-violet-500/10"
            >
              <Radio className="w-4 h-4" />
              <span className="hidden xl:inline">En vivo</span>
            </Link>
          </div>
        </div>
      </div>

      {isMobileSearchOpen && (
        <div className="md:hidden bg-obsidian/[0.98] sm:backdrop-blur-md border-t border-white/8 px-4 py-3">
          <form onSubmit={handleSearch} className="flex items-center gap-2" role="search">
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                <svg
                  className="w-4 h-4 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>
              </div>
              <input
                ref={mobileInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="w-full bg-surface-1 border border-white/8 text-white placeholder-slate-500 rounded-full pl-10 pr-4 py-2.5 text-sm focus:outline-none focus:border-violet-400/70 focus:ring-2 focus:ring-violet-400/20 transition-all duration-200"
                enterKeyHint="search"
                {...mobileSuggest.inputProps}
              />
              {mobileSuggest.dropdown}
            </div>
            <button
              type="submit"
              className="bg-violet-500 hover:bg-violet-500 shadow-glow text-white font-bold px-4 py-2.5 rounded-full text-sm transition-colors duration-200 shrink-0"
            >
              Buscar
            </button>
            <button
              type="button"
              onClick={() => {
                setIsMobileSearchOpen(false)
                setQuery('')
              }}
              className="p-2 text-slate-400 hover:text-white transition-colors"
              aria-label="Cerrar búsqueda"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </form>
        </div>
      )}
    </header>
  )
}
