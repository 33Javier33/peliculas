import type { Metadata } from 'next'
import { Suspense } from 'react'
import MusicFeedClient from '@/components/MusicFeedClient'

export const metadata: Metadata = { title: 'Videos del canal — Música' }

// Videos de un canal (al tocar el nombre del canal en «Videos para ti»): ?nombre=…&v=…
export default function MusicChannelFeedPage({ searchParams }: { searchParams: { nombre?: string; v?: string; t?: string } }) {
  const name = (searchParams.nombre || '').slice(0, 100)
  const v = /^[A-Za-z0-9_-]{11}$/.test(searchParams.v || '') ? (searchParams.v as string) : ''
  return (
    <Suspense>
      <MusicFeedClient key={`${name}|${v}`} channel={{ name, video: v ? { id: v, title: (searchParams.t || '').slice(0, 200), channel: name } : null }} />
    </Suspense>
  )
}
