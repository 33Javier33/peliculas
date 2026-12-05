'use client'

import Link from 'next/link'
import { Play, Shuffle, Loader2, ChevronRight } from 'lucide-react'
import SwipeRow from '@/components/SwipeRow'
import { useMusicStore } from '@/store/musicStore'
import { withoutBlocked, useBlockedVersion } from '@/store/blockStore'
import { dzToVideo, type DzAlbum, type DzArtist, type DzPlaylist, type DzTrack } from '@/lib/deezer-explore'
import type { MusicVideo } from '@/lib/youtube-music'

// Piezas de Explorar (datos de Deezer): secciones, listas de canciones y filas de álbumes,
// artistas y playlists.

export function playDz(tracks: DzTrack[], i = 0, shuffle = false) {
  const list = withoutBlocked(tracks.map(dzToVideo))
  if (!list.length) return
  const st = useMusicStore.getState()
  if (st.shuffle !== shuffle) st.toggleShuffle()
  st.setRadioEnabled(true)
  const at = Math.max(0, list.findIndex((v) => v.id === `dz-${tracks[i]?.id}`))
  st.play(list, shuffle ? Math.floor(Math.random() * list.length) : at)
  st.setIsPlaying(true)
}

export function Section({ title, sub, action, children, className = 'mt-8' }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className="mb-3 flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-white text-xl font-bold font-display truncate">{title}</h2>
          {sub && <p className="text-slate-500 text-xs truncate">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function PlayButtons({ tracks }: { tracks: DzTrack[] | null | undefined }) {
  if (!tracks?.length) return null
  return (
    <div className="flex gap-2 shrink-0">
      <button onClick={() => playDz(tracks)} className="h-9 inline-flex items-center gap-1.5 rounded-full bg-white px-4 text-sm font-bold text-black">
        <Play className="w-4 h-4" fill="currentColor" /> Reproducir
      </button>
      <button onClick={() => playDz(tracks, 0, true)} className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-surface-2 text-white" aria-label="Aleatorio">
        <Shuffle className="w-4 h-4" />
      </button>
    </div>
  )
}

export function Loading() {
  return (
    <div className="flex items-center gap-2 py-3 text-sm text-slate-500">
      <Loader2 className="w-4 h-4 animate-spin" /> Cargando…
    </div>
  )
}

/** Canciones numeradas (tocar = suena desde ahí; deslizar = guardar o a la cola) */
export function TrackList({ tracks, max, numbered = true }: { tracks: DzTrack[]; max?: number; numbered?: boolean }) {
  useBlockedVersion()
  const shown = (max ? tracks.slice(0, max) : tracks).filter((t) => withoutBlocked([dzToVideo(t)]).length)
  return (
    <ol className="divide-y divide-white/5">
      {shown.map((t, i) => {
        const v: MusicVideo = dzToVideo(t)
        return (
          <li key={t.id}>
            <SwipeRow track={v}>
              <button onClick={() => playDz(tracks, tracks.indexOf(t))} className="w-full flex items-center gap-3 py-2 text-left">
                {numbered && <span className="w-6 text-right text-slate-500 text-sm tabular-nums shrink-0">{i + 1}</span>}
                <span className="relative w-12 h-12 rounded-md overflow-hidden shrink-0 bg-surface-2">
                  {t.album?.cover_medium && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={t.album.cover_medium} alt="" loading="lazy" className="w-full h-full object-cover" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-white text-[15px] font-semibold truncate">{t.title_short || t.title}</span>
                  <span className="block text-slate-400 text-sm truncate">{t.artist.name}</span>
                </span>
                <span className="text-slate-500 text-xs tabular-nums shrink-0">{v.duration}</span>
              </button>
            </SwipeRow>
          </li>
        )
      })}
    </ol>
  )
}

const rowCls = 'flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]'

export function AlbumRow({ albums }: { albums: DzAlbum[] }) {
  return (
    <div className={rowCls}>
      {albums.map((a) => (
        <Link key={a.id} href={`/music/album/${a.id}`} className="shrink-0 w-36 group">
          <span className="block w-36 h-36 rounded-lg overflow-hidden bg-surface-2">
            {a.cover_medium && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.cover_big || a.cover_medium} alt="" loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
            )}
          </span>
          <span className="block mt-2 text-white text-sm font-semibold line-clamp-2 leading-tight">{a.title}</span>
          <span className="block text-slate-400 text-xs truncate">{a.artist?.name}</span>
        </Link>
      ))}
    </div>
  )
}

export function ArtistRow({ artists }: { artists: DzArtist[] }) {
  return (
    <div className={rowCls}>
      {artists.map((a) => (
        <Link key={a.id} href={`/music/artist/${a.id}`} className="shrink-0 w-28 text-center group">
          <span className="block w-28 h-28 rounded-full overflow-hidden bg-surface-2 border border-white/10">
            {a.picture_medium && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.picture_big || a.picture_medium} alt="" loading="lazy" className="w-full h-full object-cover" />
            )}
          </span>
          <span className="block mt-2 text-white text-sm font-semibold line-clamp-2">{a.name}</span>
        </Link>
      ))}
    </div>
  )
}

export function PlaylistRow({ playlists }: { playlists: DzPlaylist[] }) {
  return (
    <div className={rowCls}>
      {playlists.map((p) => (
        <Link key={p.id} href={`/music/deezer/playlist/${p.id}`} className="shrink-0 w-36 group">
          <span className="block w-36 h-36 rounded-lg overflow-hidden bg-surface-2">
            {p.picture_medium && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.picture_big || p.picture_medium} alt="" loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
            )}
          </span>
          <span className="block mt-2 text-white text-sm font-semibold line-clamp-2 leading-tight">{p.title}</span>
          {p.nb_tracks ? <span className="block text-slate-400 text-xs">{p.nb_tracks} canciones</span> : null}
        </Link>
      ))}
    </div>
  )
}

export function SeeAll({ href, onClick }: { href?: string; onClick?: () => void }) {
  const cls = 'shrink-0 inline-flex items-center gap-0.5 text-sm font-semibold text-slate-300'
  return href ? (
    <Link href={href} className={cls}>
      Ver todo <ChevronRight className="w-4 h-4" />
    </Link>
  ) : (
    <button onClick={onClick} className={cls}>
      Ver todo <ChevronRight className="w-4 h-4" />
    </button>
  )
}
