'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import BackButton from '@/components/BackButton'
import { Section, PlayButtons, TrackList, AlbumRow, ArtistRow, PlaylistRow, Loading } from '@/components/DeezerBits'
import { dz, type DzTrack, type DzAlbum, type DzArtist, type DzPlaylist, type DzGenre } from '@/lib/deezer-explore'

// Un género de Deezer: sus éxitos, lanzamientos, artistas y playlists
export default function DzGenreClient({ id }: { id: string }) {
  const [genre, setGenre] = useState<DzGenre | null>(null)
  const [chart, setChart] = useState<{ tracks?: { data: DzTrack[] }; albums?: { data: DzAlbum[] }; playlists?: { data: DzPlaylist[] } } | null>(null)
  const [releases, setReleases] = useState<DzAlbum[] | null>(null)
  const [artists, setArtists] = useState<DzArtist[] | null>(null)
  useEffect(() => {
    dz<DzGenre>(`genre/${id}`, 7 * 86400_000).then(setGenre)
    dz<typeof chart>(`chart/${id}?limit=50`).then(setChart)
    dz<{ data?: DzAlbum[] }>(`editorial/${id}/releases?limit=30`).then((d) => setReleases(d?.data ?? []))
    dz<{ data?: DzArtist[] }>(`genre/${id}/artists`).then((d) => setArtists(d?.data ?? []))
  }, [id])
  const tracks = chart?.tracks?.data ?? []
  return (
    <div className="pt-20 bg-obsidian min-h-screen pb-28">
      <div className="max-w-5xl mx-auto px-4 py-6">
        <BackButton fallbackHref="/music/explorar" className="inline-flex items-center gap-1.5 text-slate-500 hover:text-violet-400 text-xs font-medium">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver
        </BackButton>
        <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.08em] text-violet-300">Género</p>
        <h1 className="text-3xl font-black text-white font-display">{genre?.name ?? '…'}</h1>
        <Section title="Lo más escuchado" action={<PlayButtons tracks={tracks} />}>
          {chart === null ? <Loading /> : tracks.length ? <TrackList tracks={tracks} max={20} /> : <p className="text-slate-500 text-sm">Sin canciones por ahora.</p>}
        </Section>
        {(releases === null || releases.length > 0) && <Section title="Nuevos lanzamientos">{releases === null ? <Loading /> : <AlbumRow albums={releases} />}</Section>}
        {!!chart?.albums?.data?.length && <Section title="Álbumes del momento"><AlbumRow albums={chart.albums.data} /></Section>}
        {(artists === null || artists.length > 0) && <Section title="Artistas">{artists === null ? <Loading /> : <ArtistRow artists={artists} />}</Section>}
        {!!chart?.playlists?.data?.length && <Section title="Playlists"><PlaylistRow playlists={chart.playlists.data} /></Section>}
      </div>
    </div>
  )
}
