import type { Metadata } from 'next'
import SongAboutPage from '@/components/SongAboutPage'

export const metadata: Metadata = { title: 'Sobre la canción' }

// /music/sobre?title=…&artist=… → la historia de la canción y del artista, en su propia página
// (no cambia aunque cambie la canción que suena)
export default function SobrePage({ searchParams }: { searchParams: { title?: string; artist?: string; album?: string } }) {
  return <SongAboutPage title={(searchParams.title || '').slice(0, 200)} artist={(searchParams.artist || '').slice(0, 120)} album={searchParams.album?.slice(0, 200)} />
}
