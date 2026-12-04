'use client'

import { useMusicStore } from '@/store/musicStore'
import { useVideoStore } from '@/store/videoStore'
import { isMusicTrack } from '@/lib/tube-music'
import type { MusicVideo } from '@/lib/youtube-music'

/** ¿Tiene «me gusta»? La música mira Tus me gusta; los videos de PulsoTube que no son música, Videos que me gustan */
export function useTrackLiked(v: MusicVideo | null | undefined): boolean {
  const inSongs = useMusicStore((s) => !!v && s.saved.some((t) => t.id === v.id))
  const inVideos = useVideoStore((s) => !!v && s.liked.some((t) => t.id === v.id))
  if (!v) return false
  return isMusicTrack(v) ? inSongs : inVideos
}
