'use client'

import { useRouter } from 'next/navigation'
import { ArrowLeft, Radio } from 'lucide-react'
import Link from 'next/link'
import BackButton from '@/components/BackButton'
import SongAboutCard from '@/components/SongAboutCard'
import ArtistAboutCard from '@/components/ArtistAboutCard'
import FollowByName from '@/components/FollowByName'

// Página fija de una canción: su historia (completa, con traductor) y la del artista. Es de la
// canción que se eligió: si después suena otra, lo que se está leyendo no cambia.
export default function SongAboutPage({ title, artist, album }: { title: string; artist: string; album?: string }) {
  const router = useRouter()
  return (
    <div className="pt-20 bg-obsidian min-h-screen pb-28">
      <div className="max-w-2xl mx-auto px-4 py-6">
        <BackButton fallbackHref="/music" className="inline-flex items-center gap-1.5 text-slate-500 hover:text-violet-400 text-xs font-medium">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver
        </BackButton>
        <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.08em] text-violet-300">Sobre la canción</p>
        <h1 className="text-3xl font-black text-white font-display leading-tight">{title || 'Canción'}</h1>
        {artist && <p className="text-slate-400 mt-1">{artist}</p>}
        {artist && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <FollowByName name={artist} onNavigate={(href: string) => router.push(href)} />
            <Link href={`/music/radio?artist=${encodeURIComponent(artist)}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-violet-300">
              <Radio className="w-4 h-4" /> Radio de {artist}
            </Link>
          </div>
        )}
        {title && artist && <SongAboutCard title={title} artist={artist} expanded className="mt-6" />}
        {artist && <ArtistAboutCard artist={artist} album={album} className="mt-6" onNavigate={(href: string) => router.push(href)} />}
      </div>
    </div>
  )
}
