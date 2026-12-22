'use client'

import { useFollowStore } from '@/store/followStore'
import { useArtistsForYou } from '@/lib/artists-for-you'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Compass, Radio } from 'lucide-react'
import BackButton from '@/components/BackButton'
import SectionSheet from '@/components/SectionSheet'
import { Section, PlayButtons, TrackList, AlbumRow, ArtistRow, PlaylistRow, Loading, SeeAll, playDz } from '@/components/DeezerBits'
import { dz, myCountry, countryTop, type DzTrack, type DzAlbum, type DzArtist, type DzPlaylist, type DzGenre, type DzRadio } from '@/lib/deezer-explore'

// Explorar: lo que se escucha ahora según Deezer (tu país y el mundo), lanzamientos, artistas,
// playlists editoriales, mixes y géneros. Todo suena con el reproductor de la app.
export default function ExploreClient() {
  const [chart, setChart] = useState<{ tracks?: { data: DzTrack[] }; albums?: { data: DzAlbum[] }; artists?: { data: DzArtist[] }; playlists?: { data: DzPlaylist[] } } | null>(null)
  const [releases, setReleases] = useState<DzAlbum[] | null>(null)
  const [genres, setGenres] = useState<DzGenre[] | null>(null)
  const [radios, setRadios] = useState<DzRadio[] | null>(null)
  const [local, setLocal] = useState<{ name: string; pl: DzPlaylist | null; tracks: DzTrack[] } | null>(null)
  const [sheet, setSheet] = useState<'world' | 'local' | null>(null)
  const [mixLoading, setMixLoading] = useState<number | null>(null)
  const follows = useFollowStore((s) => s.artists)
  const forYou = useArtistsForYou()

  useEffect(() => {
    dz<typeof chart>('chart/0?limit=50').then(setChart)
    dz<{ data?: DzAlbum[] }>('editorial/0/releases?limit=30').then((d) => setReleases(d?.data ?? []))
    dz<{ data?: DzGenre[] }>('genre', 7 * 86400_000).then((d) => setGenres((d?.data ?? []).filter((g) => g.id !== 0)))
    // (Deezer dejó de responder «radio/top»: la sección quedaba vacía)
    dz<{ data?: DzRadio[] }>('radio/lists?limit=20').then((d) => setRadios(d?.data ?? []))
    const c = myCountry()
    if (c)
      countryTop(c.name).then(async (pl) => {
        if (!pl) return setLocal({ name: c.name, pl: null, tracks: [] })
        const d = await dz<{ data?: DzTrack[] }>(`playlist/${pl.id}/tracks?limit=100`)
        setLocal({ name: c.name, pl, tracks: d?.data ?? [] })
      })
  }, [])

  const playMix = async (r: DzRadio) => {
    setMixLoading(r.id)
    const d = await dz<{ data?: DzTrack[] }>(`radio/${r.id}/tracks?limit=40`, 3600_000)
    setMixLoading(null)
    if (d?.data?.length) playDz(d.data, 0, true)
  }
  const world = chart?.tracks?.data ?? []
  const countryName = (n: string) => ({ Mexico: 'México', Peru: 'Perú', Spain: 'España', USA: 'Estados Unidos', Brazil: 'Brasil', Panama: 'Panamá', France: 'Francia', Germany: 'Alemania', Italy: 'Italia', UK: 'Reino Unido', Canada: 'Canadá', 'Dominican Republic': 'República Dominicana' })[n] ?? n

  return (
    <div className="pt-20 bg-obsidian min-h-screen pb-28">
      <div className="max-w-5xl mx-auto px-4 py-6">
        <BackButton fallbackHref="/music" className="inline-flex items-center gap-1.5 text-slate-500 hover:text-violet-400 text-xs font-medium">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver
        </BackButton>
        <h1 className="mt-3 flex items-center gap-2 text-3xl font-black text-white font-display">
          <Compass className="w-7 h-7 text-violet-300" /> Explorar
        </h1>
        <p className="text-slate-500 text-sm mt-1">Lo que se escucha ahora, lanzamientos, géneros y playlists (datos de Deezer)</p>

        {local && local.tracks.length > 0 && (
          <Section title={`Top ${countryName(local.name)}`} sub="Lo más escuchado en tu país" action={<PlayButtons tracks={local.tracks} />}>
            <TrackList tracks={local.tracks} max={5} />
            <div className="mt-1"><SeeAll onClick={() => setSheet('local')} /></div>
          </Section>
        )}

        <Section title="Top mundial" sub="Las canciones más escuchadas hoy" action={<PlayButtons tracks={world} />}>
          {chart === null ? <Loading /> : <TrackList tracks={world} max={5} />}
          {world.length > 5 && <div className="mt-1"><SeeAll onClick={() => setSheet('world')} /></div>}
        </Section>

        <Section title="Nuevos lanzamientos" sub="Discos recién salidos">
          {releases === null ? <Loading /> : <AlbumRow albums={releases} />}
        </Section>

        {(radios === null || radios.length > 0) && (
          <Section title="Mixes" sub="Radios de Deezer por estilo: se arman al tocarlas">
            {radios === null ? (
              <Loading />
            ) : (
              <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]">
                {radios.map((r) => (
                  <button key={r.id} onClick={() => playMix(r)} className="shrink-0 w-32 text-left group">
                    <span className="relative block w-32 h-32 rounded-lg overflow-hidden bg-surface-2">
                      {r.picture_medium && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.picture_medium} alt="" loading="lazy" className="w-full h-full object-cover" />
                      )}
                      <span className="absolute right-2 bottom-2 w-9 h-9 rounded-full bg-black/55 flex items-center justify-center text-white">
                        {mixLoading === r.id ? <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" /> : <Radio className="w-4 h-4" />}
                      </span>
                    </span>
                    <span className="block mt-2 text-white text-sm font-semibold line-clamp-2">{r.title}</span>
                  </button>
                ))}
              </div>
            )}
          </Section>
        )}

        <Section title="Álbumes del momento">{chart === null ? <Loading /> : <AlbumRow albums={chart?.albums?.data ?? []} />}</Section>
        {/* Artistas según tus gustos (los que sigues y parecidos a ellos y a tus Me gusta) */}
        {follows.length > 0 && (
          <Section title="Artistas que sigues">
            <ArtistRow artists={follows.map((a) => ({ id: a.id, name: a.name, picture_medium: a.picture }))} />
          </Section>
        )}
        {forYou.seeds.length > 0 ? (
          <Section title="Artistas para ti" sub={`Parecidos a ${forYou.seeds.slice(0, 3).join(', ')}${forYou.seeds.length > 3 ? ' y otros que te gustan' : ''}`}>
            {forYou.artists === null ? <Loading /> : forYou.artists.length ? <ArtistRow artists={forYou.artists.map((a) => ({ id: a.id, name: a.name, picture_medium: a.picture }))} /> : <p className="text-slate-500 text-sm">Sigue artistas o dale Me gusta a canciones para ver recomendaciones.</p>}
          </Section>
        ) : (
          <Section title="Artistas del momento" sub="Sigue artistas o dale Me gusta a canciones y aquí verás los parecidos a tus gustos">
            {chart === null ? <Loading /> : <ArtistRow artists={chart?.artists?.data ?? []} />}
          </Section>
        )}
        <Section title="Playlists destacadas" sub="Elegidas por Deezer">{chart === null ? <Loading /> : <PlaylistRow playlists={chart?.playlists?.data ?? []} />}</Section>

        <Section title="Géneros">
          {genres === null ? (
            <Loading />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {genres.map((g) => (
                <Link key={g.id} href={`/music/explorar/genero/${g.id}`} className="relative h-20 rounded-xl overflow-hidden bg-surface-2 group">
                  {g.picture_medium && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.picture_medium} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover opacity-60 group-hover:scale-105 transition-transform duration-500" />
                  )}
                  <span className="absolute inset-0 bg-gradient-to-r from-black/70 to-transparent" />
                  <span className="absolute left-3 bottom-2 text-white font-bold">{g.name}</span>
                </Link>
              ))}
            </div>
          )}
        </Section>
      </div>
      {sheet && (
        <SectionSheet
          title={sheet === 'world' ? 'Top mundial' : `Top ${countryName(local?.name ?? '')}`}
          subtitle="Toca una canción para escucharla desde ahí"
          onClose={() => setSheet(null)}
          action={<PlayButtons tracks={sheet === 'world' ? world : local?.tracks} />}
        >
          <TrackList tracks={sheet === 'world' ? world : local?.tracks ?? []} />
        </SectionSheet>
      )}
    </div>
  )
}
