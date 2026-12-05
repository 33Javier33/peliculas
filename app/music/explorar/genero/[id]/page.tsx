import type { Metadata } from 'next'
import DzGenreClient from '@/components/DzGenreClient'

export const metadata: Metadata = { title: 'Género' }

export default function GenrePage({ params }: { params: { id: string } }) {
  return <DzGenreClient id={/^\d+$/.test(params.id) ? params.id : '0'} />
}
