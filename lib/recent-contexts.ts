'use client'

import { useMusicStore } from '@/store/musicStore'
import type { MusicVideo } from '@/lib/youtube-music'

// «Lo último que escuchaste» (como los accesos de arriba en Spotify): cada vez que se pone a sonar
// un disco, un artista, una playlist, un género o una radio, se recuerda (aunque no esté guardado)
// con sus canciones, para que el inicio lo muestre arriba y se pueda volver a poner de un toque.

export type RecentCtx = {
  key: string
  href: string
  title: string
  image?: string
  round?: boolean
  at: number
  tracks: MusicVideo[]
}

const KEY = 'cpn-qa-recent'
export const RECENT_EVENT = 'cpn-qa-recent'
const MAX = 16

export function readRecent(): RecentCtx[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(v) ? (v as RecentCtx[]) : []
  } catch {
    return []
  }
}

function save(list: RecentCtx[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // Sin espacio: se guardan menos
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, 6)))
    } catch {}
  }
  try {
    window.dispatchEvent(new Event(RECENT_EVENT))
  } catch {}
}

const metaImage = () => document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content || undefined
const pageTitle = () => (document.querySelector('main h1, h1')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90)

/** De qué página salió lo que suena (null: no es un disco, artista, playlist, género ni radio) */
function contextFor(path: string, cur: MusicVideo | undefined, queue: MusicVideo[]): Omit<RecentCtx, 'at' | 'tracks'> | null {
  if (cur?.streamUrl) return { key: `radio:${cur.id}`, href: '/music/radio', title: cur.title, image: cur.thumbnail || undefined }
  const rules: [RegExp, string, boolean][] = [
    [/^\/music\/album\/([^/?#]+)/, 'album', false],
    [/^\/music\/artist\/([^/?#]+)/, 'artist', true],
    [/^\/music\/playlist\/(?!compartida)([^/?#]+)/, 'playlist', false],
    [/^\/music\/deezer\/playlist\/([^/?#]+)/, 'dzplaylist', false],
    [/^\/music\/archive\/([^?#]+)/, 'archive', false],
    [/^\/music\/archive-artist\/([^/?#]+)/, 'archive-artist', true],
    [/^\/music\/explorar\/genero\/([^/?#]+)/, 'genre', false],
    [/^\/a\/([^/?#]+)\/([^/?#]+)/, 'shared', false],
  ]
  for (const [re, kind, round] of rules) {
    const m = path.match(re)
    if (!m) continue
    const title = pageTitle()
    if (!title) return null
    const image = (round ? metaImage() : undefined) || queue.find((t) => t.thumbnail)?.thumbnail || metaImage()
    return { key: `${kind}:${m.slice(1).join('/')}`, href: path, title, image, round }
  }
  return null
}

let started = false
/** Empieza a recordar lo que se pone a sonar (una vez, desde el reproductor) */
export function trackRecentContexts() {
  if (started || typeof window === 'undefined') return
  started = true
  let gen = useMusicStore.getState().playGen
  useMusicStore.subscribe((s) => {
    if (s.playGen === gen) return
    gen = s.playGen
    // (al momento: la página que lo puso a sonar sigue a la vista)
    try {
      const cur = s.queue[s.currentIndex]
      const ctx = contextFor(location.pathname, cur, s.queue)
      if (!ctx) return
      const tracks = (cur?.streamUrl ? [cur] : s.queue.slice(0, 60)).map((t) => ({ ...t, description: '' }))
      const list = readRecent().filter((r) => r.key !== ctx.key && r.href !== ctx.href)
      save([{ ...ctx, at: Date.now(), tracks }, ...list].slice(0, MAX))
    } catch {}
  })
}
