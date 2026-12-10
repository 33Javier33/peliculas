import type { Metadata } from 'next'
import { Suspense } from 'react'
import ShortsClient from '@/components/ShortsClient'

export const metadata: Metadata = { title: 'Shorts', description: 'Videos cortos: desliza hacia arriba para ver el siguiente' }

export default function ShortsPage() {
  return (
    <Suspense fallback={<div className="fixed inset-0 bg-black" />}>
      <ShortsClient />
    </Suspense>
  )
}
