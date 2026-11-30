import { redirect } from 'next/navigation'
import { headers } from 'next/headers'

// CineLatino ahora está dentro de Películas. En PulsoMusic (solo música) va a Videos musicales
// directo desde el servidor (antes el servidor llevaba a Películas y la app, a la vez, a Música:
// los dos cambios chocaban y la página se caía)
export default function CineRedirect({ searchParams }: { searchParams: { q?: string } }) {
  const music = /CPNFlavor\/music/i.test(headers().get('user-agent') || '')
  const q = (searchParams.q || '').slice(0, 200)
  if (music) redirect(q ? `/music/videos?q=${encodeURIComponent(q)}` : '/music/videos')
  redirect(q ? `/peliculas?tab=cine&q=${encodeURIComponent(q)}` : '/peliculas?tab=cine')
}
