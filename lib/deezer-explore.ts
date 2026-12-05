'use client'

import { cachedJson } from '@/lib/client-cache'
import type { MusicVideo } from '@/lib/youtube-music'

// Datos de Deezer para Explorar. Las canciones quedan «pendientes»: la app busca su video de
// YouTube justo antes de que suenen (lo mismo que los álbumes del catálogo).

export interface DzTrack {
  id: number
  title: string
  title_short?: string
  duration: number
  rank?: number
  artist: { id: number; name: string; picture_medium?: string }
  album?: { id: number; title: string; cover_medium?: string; cover_big?: string }
}
export interface DzAlbum {
  id: number
  title: string
  cover_medium?: string
  cover_big?: string
  release_date?: string
  artist?: { id: number; name: string }
}
export interface DzArtist {
  id: number
  name: string
  picture_medium?: string
  picture_big?: string
  nb_fan?: number
}
export interface DzPlaylist {
  id: number
  title: string
  picture_medium?: string
  picture_big?: string
  nb_tracks?: number
  user?: { name: string }
  description?: string
  tracks?: { data: DzTrack[] }
}
export interface DzGenre {
  id: number
  name: string
  picture_medium?: string
}
export interface DzRadio {
  id: number
  title: string
  picture_medium?: string
}

/** Consulta a Deezer (por el servidor de la app, guardada 6 h en el teléfono) */
export function dz<T>(path: string, ttl = 6 * 3600_000): Promise<T | null> {
  return cachedJson<T>(`/api/deezer/${path}`, ttl, (d) => !!d && !(d as { error?: unknown }).error)
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Canción de Deezer → canción de la app (suena con su video de YouTube) */
export function dzToVideo(t: DzTrack): MusicVideo {
  const title = t.title_short || t.title
  return {
    id: `dz-${t.id}`,
    title: `${t.artist.name} - ${title}`,
    channelTitle: t.artist.name,
    thumbnail: t.album?.cover_big || t.album?.cover_medium || '',
    publishedAt: '',
    description: t.album?.title || '',
    duration: fmt(t.duration),
    album: t.album?.title,
    pending: { artist: t.artist.name, title, duration: t.duration },
    artistId: t.artist.id,
  }
}

// País del teléfono (por su idioma) → nombre con que Deezer publica su «Top <país>»
const COUNTRY: Record<string, string> = {
  CL: 'Chile', AR: 'Argentina', MX: 'Mexico', CO: 'Colombia', PE: 'Peru', ES: 'Spain', US: 'USA', BR: 'Brazil', EC: 'Ecuador', VE: 'Venezuela',
  UY: 'Uruguay', PY: 'Paraguay', BO: 'Bolivia', CR: 'Costa Rica', GT: 'Guatemala', DO: 'Dominican Republic', PA: 'Panama', FR: 'France',
  DE: 'Germany', IT: 'Italy', GB: 'UK', PT: 'Portugal', CA: 'Canada',
}
export function myCountry(): { code: string; name: string } | null {
  try {
    const code = (navigator.language.split('-')[1] || '').toUpperCase()
    return COUNTRY[code] ? { code, name: COUNTRY[code] } : null
  } catch {
    return null
  }
}

/** Playlist oficial «Top <país>» de Deezer Charts */
export async function countryTop(name: string): Promise<DzPlaylist | null> {
  const r = await dz<{ data?: DzPlaylist[] }>(`search/playlist?q=${encodeURIComponent(`Top ${name}`)}`, 24 * 3600_000)
  const list = r?.data ?? []
  return list.find((p) => /deezer/i.test(p.user?.name || '') && new RegExp(`^top ${name}$`, 'i').test(p.title.trim())) ?? list.find((p) => /deezer/i.test(p.user?.name || '')) ?? null
}
