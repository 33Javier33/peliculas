import type { Metadata } from 'next'
import ArtistRadioClient from '@/components/ArtistRadioClient'

export const metadata: Metadata = { title: 'Radio del artista' }

// /music/radio?artist=Nombre → la radio del artista: reproducirla, artistas parecidos y su género
export default function ArtistRadioPage({ searchParams }: { searchParams: { artist?: string } }) {
  return <ArtistRadioClient artist={(searchParams.artist || '').slice(0, 100)} />
}
