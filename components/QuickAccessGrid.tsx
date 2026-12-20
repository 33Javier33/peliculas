'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { Heart, ListMusic, Disc3, Play, Pause, Loader2 } from 'lucide-react'
import type { MusicVideo } from '@/lib/youtube-music'
import { cachedJson } from '@/lib/client-cache'
import { useMusicStore } from '@/store/musicStore'
import { usePlaylistStore } from '@/store/playlistStore'
import { useFollowStore } from '@/store/followStore'
import { useLinksStore } from '@/store/linksStore'
import { readRecent, RECENT_EVENT, type RecentCtx } from '@/lib/recent-contexts'

// Accesos rápidos (como en Spotify): Tus me gusta, tus playlists, artistas que sigues y discos
// guardados, en dos columnas. Como en Spotify:
// - Lo último que escuchaste va primero (no lo último que creaste o seguiste)
// - Lo que está sonando (p. ej. Tus me gusta) se marca con barritas animadas y el nombre en color
// - Tocar el acceso lo abre; el botón ▶ reproduce ahí mismo (y en lo que suena, pausa)

const PLAYED_KEY = 'cpn-qa-played'
function readPlayed(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(PLAYED_KEY) || '{}') || {}
  } catch {
    return {}
  }
}
function markPlayed(key: string) {
  try {
    const m = readPlayed()
    if (Date.now() - (m[key] || 0) < 60_000) return
    m[key] = Date.now()
    localStorage.setItem(PLAYED_KEY, JSON.stringify(m))
  } catch {}
}
// Último acceso puesto a sonar desde aquí (para los artistas, cuya lista se arma aparte)
let lastTile: string | null = null

/** Barritas de «está sonando» */
export function PlayingBars({ paused, className = '' }: { paused?: boolean; className?: string }) {
  return (
    <span className={`cpn-bars inline-flex items-end gap-[2px] h-3.5 ${className}`} data-paused={paused ? '' : undefined} aria-hidden>
      <span className="w-[3px] h-full rounded-sm bg-current" />
      <span className="w-[3px] h-full rounded-sm bg-current" />
      <span className="w-[3px] h-full rounded-sm bg-current" />
    </span>
  )
}
type Tile = {
  key: string
  href: string
  title: string
  image?: string
  round?: boolean
  icon?: 'heart' | 'playlist' | 'disc'
  at: number
  /** Las canciones para reproducir ahí mismo (o cómo conseguirlas) */
  tracks: () => MusicVideo[] | Promise<MusicVideo[]>
  /** Sus canciones (para saber si lo que suena viene de aquí); artistas: su nombre */
  ids?: Set<string>
  artist?: string
}

export default function QuickAccessGrid() {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const liked = useMusicStore((s) => s.saved)
  const savedAlbums = useMusicStore((s) => s.savedAlbums)
  const playlists = usePlaylistStore((s) => s.playlists)
  const artists = useFollowStore((s) => s.artists)
  const linkAlbums = useLinksStore((s) => s.albums)
  const [played, setPlayed] = useState<Record<string, number>>({})
  useEffect(() => setPlayed(readPlayed()), [])
  // Lo último que escuchaste (aunque no lo hayas guardado), como en Spotify
  const [recent, setRecent] = useState<RecentCtx[]>([])
  useEffect(() => {
    const load = () => setRecent(readRecent())
    load()
    window.addEventListener(RECENT_EVENT, load)
    return () => window.removeEventListener(RECENT_EVENT, load)
  }, [])

  const tiles = useMemo(() => {
    const list: Tile[] = []
    for (const p of playlists) list.push({ key: `p-${p.id}`, href: `/music/playlist/${p.id}`, title: p.name, image: p.tracks[0]?.thumbnail, icon: 'playlist', at: p.updatedAt, tracks: () => p.tracks, ids: new Set(p.tracks.map((t) => t.id)) })
    for (const a of artists)
      list.push({
        key: `a-${a.id}`,
        href: `/music/artist/${a.id}`,
        title: a.name,
        image: a.picture,
        round: true,
        at: (a as { followedAt?: number }).followedAt ?? 0,
        artist: a.name,
        // Sus canciones más escuchadas (y las tuyas de ese artista primero)
        tracks: async () => {
          const d = await cachedJson<{ tracks?: MusicVideo[] }>(`/api/catalog/artist-tracks?id=${a.id}`, 6 * 3600_000)
          const want = a.name.trim().toLowerCase()
          const mine = useMusicStore.getState().saved.filter((t) => (t.artist || t.channelTitle || '').toLowerCase().includes(want))
          return [...mine, ...(d?.tracks ?? [])]
        },
      })
    for (const a of savedAlbums) {
      const dz = a.id.match(/^deezer-(\d+)$/)?.[1]
      list.push({ key: `s-${a.id}`, href: dz ? `/music/album/${dz}` : `/music/library?album=${encodeURIComponent(a.id)}`, title: a.title, image: a.cover, icon: 'disc', at: a.savedAt, tracks: () => a.tracks, ids: new Set(a.tracks.map((t) => t.id)) })
    }
    for (const a of linkAlbums) {
      const dz = a.id.match(/^ytalb-(\d+)$/)?.[1]
      list.push({
        key: `l-${a.id}`,
        href: dz ? `/music/album/${dz}` : `/music/library?album=${encodeURIComponent(a.id)}`,
        title: a.title,
        image: a.cover,
        icon: 'disc',
        at: a.addedAt,
        ids: new Set(a.trackIds),
        tracks: () => {
          const all = useLinksStore.getState().tracks
          return a.trackIds.map((id) => all.find((t) => t.id === id)).filter((t): t is MusicVideo => !!t)
        },
      })
    }
    // Lo escuchado hace poco: si ya está (guardado o seguido) sube a su lugar; si no, se agrega
    for (const r of recent) {
      const same = list.find((t) => t.href === r.href)
      if (same) {
        same.at = Math.max(same.at, r.at)
        continue
      }
      list.push({
        key: `r-${r.key}`,
        href: r.href,
        title: r.title,
        image: r.image,
        round: r.round,
        icon: 'disc',
        at: r.at,
        tracks: () => r.tracks,
        ids: new Set(r.tracks.map((t) => t.id)),
      })
    }
    const savedNow = useMusicStore.getState().saved
    const likedTile: Tile = {
      key: 'liked',
      href: '/music/me-gusta',
      title: 'Tus me gusta',
      icon: 'heart',
      at: savedNow.reduce((m, t) => Math.max(m, t.savedAt || 0), 0),
      tracks: () => [...useMusicStore.getState().saved].sort((a, b) => b.savedAt - a.savedAt),
      ids: new Set(savedNow.map((t) => t.id)),
    }
    // Lo último que sonó (o se creó/guardó) primero
    const when = (t: Tile) => Math.max(played[t.key] || 0, t.at)
    const seen = new Set<string>()
    const rest = list
      .sort((a, b) => when(b) - when(a))
      .filter((t) => !seen.has(t.title.toLowerCase()) && seen.add(t.title.toLowerCase()))
    // Tus me gusta siempre a mano, primera (como en Spotify): antes, al guardar varios discos, se
    // iba fuera de los 8 accesos
    return (liked.length ? [likedTile, ...rest] : rest).slice(0, 8)
  }, [liked, savedAlbums, playlists, artists, linkAlbums, played, recent])

  // ¿Qué acceso está sonando? (la canción actual es de ahí y casi toda la cola también)
  const queue = useMusicStore((s) => s.queue)
  const currentId = useMusicStore((s) => (s.isVisible ? s.queue[s.currentIndex]?.id : undefined))
  const isPlaying = useMusicStore((s) => s.isPlaying)
  const activeKey = useMemo(() => {
    if (!currentId) return null
    const cur = queue.find((t) => t.id === currentId)
    let best: { key: string; score: number } | null = null
    for (const t of tiles) {
      let score = 0
      if (t.ids) {
        if (!t.ids.has(currentId)) continue
        const n = queue.filter((q) => t.ids!.has(q.id)).length
        score = n / Math.max(1, queue.length)
        if (score < 0.6 && lastTile !== t.key) continue
      } else if (t.artist && cur) {
        const want = t.artist.trim().toLowerCase()
        const by = (q: MusicVideo) => `${q.channelTitle || ''} ${q.title}`.toLowerCase().includes(want)
        if (!by(cur)) continue
        score = queue.filter(by).length / Math.max(1, queue.length)
        if (score < 0.6 && lastTile !== t.key) continue
      } else continue
      if (lastTile === t.key) score += 1
      if (!best || score > best.score) best = { key: t.key, score }
    }
    return best?.key ?? null
  }, [tiles, queue, currentId])
  // Lo que suena pasa a ser lo «último escuchado»
  useEffect(() => {
    if (activeKey && isPlaying) markPlayed(activeKey)
  }, [activeKey, isPlaying])

  const [busy, setBusy] = useState<string | null>(null)
  const playTile = async (t: Tile) => {
    if (busy) return
    // El que ya suena: pausa o sigue (como en Spotify)
    if (t.key === activeKey) {
      useMusicStore.getState().togglePlay()
      return
    }
    setBusy(t.key)
    const list = await Promise.resolve(t.tracks()).catch(() => [] as MusicVideo[])
    setBusy(null)
    if (!list.length) return
    const st = useMusicStore.getState()
    if (st.shuffle) st.toggleShuffle()
    lastTile = t.key
    markPlayed(t.key)
    st.play(list, 0)
  }

  if (!mounted || tiles.length === 0) return null
  return (
    <section className="cpn-quick mb-7 grid grid-cols-2 gap-1.5">
      {tiles.map((t) => {
        const active = t.key === activeKey
        return (
          <div key={t.key} className={`group relative flex items-center rounded-md overflow-hidden min-w-0 h-12 transition-colors ${active ? 'bg-surface-2' : 'bg-surface-2/70 hover:bg-surface-2'}`}>
            {/* Tocar abre el disco, la playlist, el artista o Tus me gusta */}
            <Link href={t.href} className="flex items-center gap-2.5 min-w-0 flex-1 h-full active:bg-white/10" aria-current={active ? 'true' : undefined}>
              <span className={`relative w-12 h-12 shrink-0 flex items-center justify-center ${t.icon === 'heart' ? 'cpn-keep bg-gradient-to-br from-violet-600 to-cyan-300 cpn-heart-tile' : 'bg-surface-1'}`}>
                {t.icon === 'heart' ? (
                  <Heart className="w-5 h-5 text-white fill-white" />
                ) : t.image ? (
                  <Image src={t.image} alt="" fill sizes="48px" className={`object-cover ${t.round ? 'rounded-full scale-[0.82]' : ''}`} />
                ) : t.icon === 'playlist' ? (
                  <ListMusic className="w-6 h-6 text-violet-300" />
                ) : (
                  <Disc3 className="w-6 h-6 text-slate-500" />
                )}
              </span>
              <span className={`min-w-0 flex-1 text-[12.5px] font-bold leading-tight line-clamp-2 ${active ? 'text-violet-300' : 'text-white'}`}>{t.title}</span>
              {/* Sonando ahora: barritas (quietas si está en pausa) */}
              {active && <PlayingBars paused={!isPlaying} className="shrink-0 mr-1 text-violet-300" />}
            </Link>
            {/* Reproducir ahí mismo; en el que suena, pausar o seguir */}
            <button
              onClick={() => playTile(t)}
              className={`shrink-0 mr-1 w-8 h-8 rounded-full cpn-play bg-violet-500 text-white flex items-center justify-center shadow-md active:scale-95 ${active ? '' : 'sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100'}`}
              aria-label={active ? (isPlaying ? `Pausar ${t.title}` : `Seguir ${t.title}`) : `Reproducir ${t.title}`}
            >
              {busy === t.key ? <Loader2 className="w-4 h-4 animate-spin" /> : active && isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white ml-0.5" />}
            </button>
          </div>
        )
      })}
    </section>
  )
}
