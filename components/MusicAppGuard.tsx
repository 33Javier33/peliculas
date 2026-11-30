'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { isMusicApp } from '@/lib/app-flavor'

// PulsoMusic (app solo de música): lo que no es música (películas, TV, videos en general) lleva a
// Música. «Ver videos de…» va a Videos musicales con esa búsqueda.
export default function MusicAppGuard() {
  const pathname = usePathname()
  const router = useRouter()
  useEffect(() => {
    if (!isMusicApp()) return
    document.documentElement.dataset.app = 'music'
    // (/cine lo cambia el servidor a Videos musicales: si además se cambiaba aquí, chocaban y la
    // página se caía)
    if (pathname.startsWith('/cine')) return
    const blocked = pathname === '/' || pathname === '/search' || pathname.startsWith('/peliculas') || pathname.startsWith('/movie') || pathname.startsWith('/tv')
    if (blocked) router.replace('/music')
  }, [pathname, router])
  return null
}
