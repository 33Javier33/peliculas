'use client'

import type { MusicVideo } from '@/lib/youtube-music'

// ¿Un video de PulsoTube es música? Mientras YouTube no confirma su categoría, se mira el título y
// el canal (video musical oficial, audio, letra, VEVO, canal «- Topic»…).
const MUSIC_HINT =
  /official\s+(music\s+)?(video|audio|visualizer)|lyric(s)?\s+video|\(lyrics?\)|\baudio\s+oficial|video\s+oficial|videoclip|\bclip\s+oficial|\bft\.|\bfeat\.|\(audio\)|\blive\s+(at|from|in)\b|en\s+vivo|ac[uú]stico|acoustic|\bremaster/i

export function looksMusical(v: Pick<MusicVideo, 'title' | 'channelTitle'>): boolean {
  return MUSIC_HINT.test(v.title) || /vevo$|\s-\s*topic$|records$|music$/i.test((v.channelTitle || '').trim())
}

/** ¿Su «me gusta» va a Tus me gusta (música)? Lo que no viene de PulsoTube siempre es música */
export function isMusicTrack(v: MusicVideo): boolean {
  if (!v.tube) return true
  return v.music ?? looksMusical(v)
}

const known = new Map<string, boolean>()

/** Pregunta a YouTube la categoría de los videos de PulsoTube de la cola y marca cuáles son música */
export async function classifyTube(ids: string[], apply: (music: Record<string, boolean>) => void) {
  const want = ids.filter((id) => !known.has(id)).slice(0, 50)
  if (want.length) {
    const d = (await fetch(`/api/yt-category?ids=${want.join(',')}`)
      .then((r) => r.json())
      .catch(() => null)) as { cats?: Record<string, string> } | null
    for (const [id, cat] of Object.entries(d?.cats ?? {})) known.set(id, cat === '10')
  }
  const out: Record<string, boolean> = {}
  for (const id of ids) if (known.has(id)) out[id] = known.get(id)!
  if (Object.keys(out).length) apply(out)
}
