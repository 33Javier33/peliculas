import type { Metadata } from 'next'
import ExploreClient from '@/components/ExploreClient'

export const metadata: Metadata = { title: 'Explorar' }

export default function ExplorePage() {
  return <ExploreClient />
}
