'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import { nativeRadioInfo, nativeRadioSrc, nativeRadioSeek } from '@/lib/native-player'
import { splitRadioTitle } from '@/lib/radio-title'
import { decodeEntities } from '@/lib/youtube-music'
import type { MusicVideo } from '@/lib/youtube-music'
import { getBestThumbnail, type YouTubeSearchItem } from '@/lib/youtube'
import { useMusicStore } from '@/store/musicStore'

// ===== La canción que suena en la radio =====
// App de Android: la lee el propio teléfono de la transmisión (al segundo que suena, también
// retrocedido). Web: el servidor lee el título que manda la emisora cada ~20 s.

export type RadioNow = {
  /** Emisora a la que corresponde */
  station: string
  raw: string
  artist: string
  song: string
  art: string
  /** Segundos atrás del vivo (solo en la app) */
  behind: number
  /** Hasta cuánto se puede retroceder (lo guardado) */
  maxBack: number
  /** ¿Se puede retroceder? (radio en el reproductor del teléfono) */
  shift: boolean
}

const EMPTY: RadioNow = { station: '', raw: '', artist: '', song: '', art: '', behind: 0, maxBack: 0, shift: false }

export const useRadioNow = create<RadioNow>(() => EMPTY)

const same = (a: RadioNow, b: RadioNow) =>
  a.station === b.station && a.raw === b.raw && a.art === b.art && a.shift === b.shift && Math.abs(a.behind - b.behind) < 1 && Math.abs(a.maxBack - b.maxBack) < 5

function put(next: RadioNow) {
  if (!same(useRadioNow.getState(), next)) useRadioNow.setState(next, true)
}

/** Sigue lo que suena en la radio actual (en el reproductor) */
export function useRadioNowPoller(video: MusicVideo | null | undefined, isPlaying: boolean) {
  const station = video?.streamUrl ? video.id : ''
  const url = video?.streamUrl || ''
  const name = video?.title || ''
  useEffect(() => {
    if (!station) {
      put(EMPTY)
      return
    }
    if (useRadioNow.getState().station !== station) put({ ...EMPTY, station })
    // App: el teléfono lo sabe al momento
    if (nativeRadioSrc(url)) {
      const read = () => {
        const i = nativeRadioInfo()
        if (!i) return put({ ...EMPTY, station, shift: true })
        put({ station, raw: i.raw, artist: i.artist, song: i.song, art: i.art, behind: i.behind, maxBack: i.maxBack, shift: true })
      }
      read()
      const iv = window.setInterval(read, 1000)
      return () => window.clearInterval(iv)
    }
    // Web: el servidor lee el título que manda la emisora
    let stop = false
    const load = async () => {
      try {
        const r = await fetch(`/api/radio/now?u=${encodeURIComponent(url)}&s=${encodeURIComponent(name)}`)
        if (!r.ok || stop) return
        const d = (await r.json()) as { raw?: string; artist?: string; song?: string; art?: string }
        const raw = d.raw ?? ''
        const { artist, song } = d.song !== undefined ? { artist: d.artist ?? '', song: d.song ?? '' } : splitRadioTitle(raw, name)
        if (!stop) put({ station, raw, artist, song, art: d.art ?? '', behind: 0, maxBack: 0, shift: false })
      } catch {}
    }
    load()
    const iv = isPlaying ? window.setInterval(load, 20000) : undefined
    return () => {
      stop = true
      if (iv) window.clearInterval(iv)
    }
  }, [station, url, name, isPlaying])
}

/** Retroceder [sec] segundos (negativo: adelantar hacia el vivo) */
export function radioShift(sec: number) {
  const { behind, maxBack } = useRadioNow.getState()
  let back = Math.min(Math.max(0, behind + sec), Math.max(0, maxBack - 2))
  // Casi en el vivo: al vivo
  if (back < 4) back = 0
  useRadioNow.setState({ behind: back })
  nativeRadioSeek(back)
}

export function radioGoLive() {
  useRadioNow.setState({ behind: 0 })
  nativeRadioSeek(0)
}

/** «Artista – Canción» de lo que suena (vacío si la emisora no lo manda) */
export function radioSongLabel(n: Pick<RadioNow, 'artist' | 'song'>): string {
  return n.song ? (n.artist ? `${n.artist} – ${n.song}` : n.song) : ''
}

/** Busca la canción de la radio en YouTube: la primera que coincida */
export async function findRadioSong(n: Pick<RadioNow, 'artist' | 'song'>): Promise<MusicVideo | null> {
  if (!n.song) return null
  try {
    const r = await fetch(`/api/youtube/search?lang=todo&q=${encodeURIComponent(`${n.artist} ${n.song}`.trim())}`)
    if (!r.ok) return null
    const d = (await r.json()) as { items?: YouTubeSearchItem[] }
    const it = (d.items ?? []).find((x) => x?.id?.videoId)
    if (!it) return null
    return {
      id: it.id.videoId,
      title: decodeEntities(it.snippet.title),
      channelTitle: decodeEntities(it.snippet.channelTitle),
      thumbnail: getBestThumbnail(it),
      publishedAt: it.snippet.publishedAt || '',
      description: '',
    }
  } catch {
    return null
  }
}

/** Guarda en «Me gusta» la canción que suena en la radio. Devuelve lo guardado (o null) */
export async function saveRadioSong(n: Pick<RadioNow, 'artist' | 'song'>): Promise<MusicVideo | null> {
  const v = await findRadioSong(n)
  if (!v) return null
  const st = useMusicStore.getState()
  if (!st.isSaved(v.id)) st.toggleSaved(v)
  return v
}
