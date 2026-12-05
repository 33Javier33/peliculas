import type { Metadata } from 'next'
import DzPlaylistClient from '@/components/DzPlaylistClient'

export const metadata: Metadata = { title: 'Playlist' }

export default function DzPlaylistPage({ params }: { params: { id: string } }) {
  return <DzPlaylistClient id={/^\d+$/.test(params.id) ? params.id : '0'} />
}
