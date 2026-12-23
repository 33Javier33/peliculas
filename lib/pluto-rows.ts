import type { FreeMovieRow } from '@/lib/pluto'
import type { TvChannel } from '@/lib/live'

/** Marca de la llave de reproducción de Pluto TV (va una sola vez en la respuesta, en «p») */
export const PLUTO_KEY = '~PK~'

const restore = (u: string | undefined, key: string) => (u ? u.split(PLUTO_KEY).join(key) : u)

/** Filas de Pluto TV de /api/free-movies?source=pluto, con la llave puesta en cada película */
export function plutoRows(d: { rows?: FreeMovieRow[]; p?: string } | null | undefined): FreeMovieRow[] {
  const rows = d?.rows ?? []
  const key = d?.p
  if (!key) return rows
  return rows.map((r) => ({ ...r, movies: r.movies.map((m) => ({ ...m, url: restore(m.url, key)!, fallbackUrl: restore(m.fallbackUrl, key) })) }))
}

/** Canales de Pluto TV de /api/tv?list=pluto&pk=1, con la llave puesta en cada canal */
export function plutoChannels(d: { channels?: TvChannel[]; p?: string } | null | undefined): TvChannel[] {
  const channels = d?.channels ?? []
  const key = d?.p
  if (!key) return channels
  return channels.map((c) => ({ ...c, url: restore(c.url, key)!, fallbackUrl: restore(c.fallbackUrl, key) }))
}
