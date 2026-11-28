'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Play, Radio, Shuffle, Tag } from 'lucide-react'
import BackButton from '@/components/BackButton'
import SwipeRow from '@/components/SwipeRow'
import { useMusicStore } from '@/store/musicStore'
import { artistGenres, artistTop, mixRadio, similarArtists, similarTracks } from '@/lib/artist-radio'
import type { MusicVideo } from '@/lib/youtube-music'
import type { CatalogArtist } from '@/lib/catalog'

// Radio de un artista (desde el ⋮ del reproductor): reproducirla, ver la lista, artistas parecidos
// (cada uno con su propia radio) y los géneros del artista.

export default function ArtistRadioClient({ artist }: { artist: string }) {
  const [list, setList] = useState<MusicVideo[] | null>(null)
  const [artists, setArtists] = useState<CatalogArtist[] | null>(null)
  const [genres, setGenres] = useState<string[]>([])

  useEffect(() => {
    if (!artist) return
    let alive = true
    setList(null)
    setArtists(null)
    setGenres([])
    Promise.all([artistTop(artist).catch(() => []), similarTracks(artist).catch(() => [])]).then(([top, sim]) => alive && setList(mixRadio(top, sim)))
    similarArtists(artist)
      .then((a) => alive && setArtists(a))
      .catch(() => alive && setArtists([]))
    artistGenres(artist)
      .then((g) => alive && setGenres(g.slice(0, 6)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [artist])

  const play = (i: number, shuffle = false) => {
    if (!list?.length) return
    const st = useMusicStore.getState()
    if (st.shuffle !== shuffle) st.toggleShuffle()
    st.setRadioEnabled(true)
    st.play(list, i)
    st.setIsPlaying(true)
  }

  if (!artist)
    return (
      <div className="pt-24 min-h-screen bg-obsidian px-4 text-center text-slate-400">
        Falta el artista. <Link href="/music" className="text-violet-300">Volver a Música</Link>
      </div>
    )

  return (
    <div className="pt-20 bg-obsidian pb-8 min-h-screen">
      <div className="max-w-3xl mx-auto px-4 py-6">
        <BackButton fallbackHref="/music" className="inline-flex items-center gap-1.5 text-slate-500 hover:text-violet-400 text-xs font-medium">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver
        </BackButton>
        <div className="mt-4 flex items-end gap-4">
          <span className="w-28 h-28 rounded-xl cpn-keep bg-gradient-to-br from-violet-600 via-fuchsia-500 to-amber-300 flex items-center justify-center shrink-0 shadow-lg">
            <Radio className="w-12 h-12 text-white" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-violet-300">Radio</p>
            <h1 className="text-3xl font-black text-white font-display leading-tight line-clamp-2">{artist}</h1>
            <p className="text-slate-400 text-sm mt-1">{artist} y artistas parecidos · sigue sola al terminar</p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button onClick={() => play(0)} disabled={!list?.length} className="inline-flex items-center gap-2 bg-white text-black font-bold px-5 py-2.5 rounded-full text-sm disabled:opacity-60">
            {list === null ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" fill="currentColor" />} Reproducir radio
          </button>
          <button onClick={() => play(Math.floor(Math.random() * (list?.length || 1)), true)} disabled={!list?.length} className="inline-flex items-center gap-2 bg-surface-1 border border-white/10 text-white font-semibold px-4 py-2.5 rounded-full text-sm disabled:opacity-60">
            <Shuffle className="w-4 h-4" /> Aleatorio
          </button>
        </div>

        {/* Géneros del artista: buscar más música de ese estilo */}
        {genres.length > 0 && (
          <div className="mt-6">
            <h2 className="text-white text-lg font-bold mb-2">Su género</h2>
            <div className="flex flex-wrap gap-2">
              {genres.map((g) => (
                <Link key={g} href={`/music?q=${encodeURIComponent(g)}`} className="inline-flex items-center gap-1.5 rounded-full bg-surface-1 border border-white/10 px-3.5 py-2 text-sm font-semibold text-slate-200 capitalize hover:border-violet-400/40">
                  <Tag className="w-3.5 h-3.5 text-violet-300" /> {g}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Artistas parecidos: su página o su propia radio */}
        {(artists === null || artists.length > 0) && (
          <div className="mt-7">
            <h2 className="text-white text-lg font-bold mb-3">Artistas similares</h2>
            {artists === null ? (
              <Loader2 className="w-5 h-5 animate-spin text-slate-500" />
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-x-3 gap-y-5">
                {artists.slice(0, 15).map((a) => (
                  <div key={a.id} className="text-center min-w-0">
                    <Link href={`/music/artist/${a.id}`} className="block group">
                      <span className="block aspect-square rounded-full overflow-hidden bg-surface-2 border border-white/10">
                        {a.picture && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={a.picture} alt="" loading="lazy" className="w-full h-full object-cover" />
                        )}
                      </span>
                      <span className="block text-white text-sm font-semibold mt-2 line-clamp-2 group-hover:text-violet-300">{a.name}</span>
                    </Link>
                    <Link href={`/music/radio?artist=${encodeURIComponent(a.name)}`} className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-violet-300">
                      <Radio className="w-3 h-3" /> Su radio
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* La lista de la radio */}
        <div className="mt-8">
          <h2 className="text-white text-lg font-bold mb-2">En esta radio</h2>
          {list === null ? (
            <div className="flex items-center gap-2 py-3 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Armando la radio…
            </div>
          ) : list.length === 0 ? (
            <p className="text-slate-500 text-sm">No se encontraron canciones para esta radio.</p>
          ) : (
            <ol className="divide-y divide-white/5 border border-white/5 rounded-xl overflow-hidden">
              {list.map((t, i) => (
                <li key={t.id}>
                  <SwipeRow track={t}>
                    <button onClick={() => play(i)} className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-white/5">
                      <span className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-surface-2">
                        {t.thumbnail && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={t.thumbnail} alt="" loading="lazy" className="w-full h-full object-cover" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-white text-sm font-semibold truncate">{t.title.replace(/^[^-–]+[-–]\s*/, '') || t.title}</span>
                        <span className="block text-slate-500 text-xs truncate">{t.channelTitle}</span>
                      </span>
                    </button>
                  </SwipeRow>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  )
}
