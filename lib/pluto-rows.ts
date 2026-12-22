import type { FreeMovieRow } from '@/lib/pluto'

/** Marca de la llave de reproducción de Pluto TV (va una sola vez en la respuesta, en «p») */
export const PLUTO_KEY = '~PK~'

/** Filas de Pluto TV de /api/free-movies?source=pluto, con la llave puesta en cada película */
export function plutoRows(d: { rows?: FreeMovieRow[]; p?: string } | null | undefined): FreeMovieRow[] {
  const rows = d?.rows ?? []
  const key = d?.p
  if (!key) return rows
  const put = (u: string | undefined) => (u ? u.split(PLUTO_KEY).join(key) : u)
  return rows.map((r) => ({ ...r, movies: r.movies.map((m) => ({ ...m, url: put(m.url)!, fallbackUrl: put(m.fallbackUrl) })) }))
}
