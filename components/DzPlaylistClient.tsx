'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import BackButton from '@/components/BackButton'
import { PlayButtons, TrackList, Loading } from '@/components/DeezerBits'
import { dz, type DzPlaylist, type DzTrack } from '@/lib/deezer-explore'

// Una playlist de Deezer: sus canciones, para escucharla entera o desde cualquier tema
export default function DzPlaylistClient({ id }: { id: string }) {
  const [pl, setPl] = useState<DzPlaylist | null | undefined>(undefined)
  const [tracks, setTracks] = useState<DzTrack[] | null>(null)
  useEffect(() => {
    dz<DzPlaylist>(`playlist/${id}`).then((p) => {
      setPl(p)
      setTracks(p?.tracks?.data ?? [])
    })
  }, [id])
  return (
    <div className="pt-20 bg-obsidian min-h-screen pb-28">
      <div className="max-w-3xl mx-auto px-4 py-6">
        <BackButton fallbackHref="/music/explorar" className="inline-flex items-center gap-1.5 text-slate-500 hover:text-violet-400 text-xs font-medium">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver
        </BackButton>
        {pl === undefined ? (
          <Loading />
        ) : !pl ? (
          <p className="mt-6 text-slate-400">No se pudo cargar la playlist.</p>
        ) : (
          <>
            <div className="mt-4 flex items-end gap-4">
              <span className="w-28 h-28 rounded-xl overflow-hidden bg-surface-2 shrink-0">
                {pl.picture_medium && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={pl.picture_big || pl.picture_medium} alt="" className="w-full h-full object-cover" />
                )}
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-violet-300">Playlist · Deezer</p>
                <h1 className="text-2xl font-black text-white font-display leading-tight line-clamp-2">{pl.title}</h1>
                <p className="text-slate-400 text-sm">{pl.nb_tracks ?? tracks?.length ?? 0} canciones</p>
              </div>
            </div>
            {pl.description && <p className="mt-3 text-slate-400 text-sm line-clamp-3">{pl.description}</p>}
            <div className="mt-4">
              <PlayButtons tracks={tracks} />
            </div>
            <div className="mt-4">{tracks === null ? <Loading /> : <TrackList tracks={tracks} />}</div>
          </>
        )}
      </div>
    </div>
  )
}
