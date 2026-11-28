'use client'

import { cachedJson } from '@/lib/client-cache'
import { useMusicStore } from '@/store/musicStore'
import type { MusicVideo } from '@/lib/youtube-music'
import type { CatalogArtist } from '@/lib/catalog'

// Radio de un artista: sus temas más escuchados mezclados con canciones de artistas parecidos.
// Al terminar sigue sola (la radio infinita de la cola agrega más del mismo estilo).

interface Top {
  id: string
  title: string
  channel: string
  thumbnail: string
  views: number
}

export const artistTop = (artist: string) =>
  cachedJson<{ tracks?: Top[] }>(`/api/artist-top?name=${encodeURIComponent(artist)}`, 12 * 3600_000, (d) => !!d?.tracks?.length).then((d) =>
    (d?.tracks ?? []).map((t) => ({ id: t.id, title: t.title, channelTitle: t.channel, thumbnail: t.thumbnail, publishedAt: '', description: '', viewCount: t.views ? String(t.views) : undefined }) as MusicVideo)
  )
export const similarTracks = (artist: string) =>
  cachedJson<{ tracks?: MusicVideo[] }>(`/api/catalog/similar?name=${encodeURIComponent(artist)}`, 3600_000, (d) => !!d?.tracks?.length).then((d) => d?.tracks ?? [])
export const similarArtists = (artist: string) =>
  cachedJson<{ artists?: CatalogArtist[] }>(`/api/catalog/related?name=${encodeURIComponent(artist)}`, 86400_000, (d) => !!d?.artists?.length).then((d) => d?.artists ?? [])
export const artistGenres = (artist: string) =>
  cachedJson<{ genres?: string[] }>(`/api/artist-genres?name=${encodeURIComponent(artist)}`, 7 * 86400_000, (d) => !!d?.genres?.length).then((d) => d?.genres ?? [])

const shuffle = <T,>(a: T[]) => {
  const b = a.slice()
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}

/** Arma la lista de la radio: una del artista, dos parecidas (sin repetir) */
export function mixRadio(top: MusicVideo[], similar: MusicVideo[], first?: MusicVideo): MusicVideo[] {
  const own = shuffle(top.slice(0, 12))
  const other = shuffle(similar)
  const out: MusicVideo[] = first ? [first] : []
  const seen = new Set(out.map((t) => t.id))
  while (own.length || other.length) {
    for (const t of [own.shift(), other.shift(), other.shift()]) if (t && !seen.has(t.id)) (seen.add(t.id), out.push(t))
  }
  return out.slice(0, 60)
}

/** La radio del artista: la canción que suena sigue sin cortarse y después viene la radio (reemplaza
 * lo que venía en la cola). Devuelve cuántas canciones se agregaron (0 si no se encontró nada) */
export async function startArtistRadio(artist: string): Promise<number> {
  const [top, similar] = await Promise.all([artistTop(artist).catch(() => []), similarTracks(artist).catch(() => [])])
  const st = useMusicStore.getState()
  const cur = st.isVisible ? st.queue[st.currentIndex] : undefined
  const list = mixRadio(top, similar).filter((t) => t.id !== cur?.id)
  if (!list.length) return 0
  if (st.shuffle) st.toggleShuffle()
  st.setRadioEnabled(true)
  if (cur) useMusicStore.setState({ queue: [...st.queue.slice(0, st.currentIndex + 1), ...list] })
  else {
    st.play(list, 0)
    st.setIsPlaying(true)
  }
  return list.length
}
