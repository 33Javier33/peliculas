'use client'

import type { MusicVideo } from '@/lib/youtube-music'
import { useMusicStore, parseTrackMeta } from '@/store/musicStore'
import { mainArtistName } from '@/lib/library-radio'

// Gusto de la persona para la radio: aprende de lo que salta (a los pocos segundos), de lo que
// escucha entero y de sus ♥. La radio evita las canciones saltadas y los artistas que se saltan
// siempre, y adelanta a los que se escuchan enteros o tienen ♥. Queda solo en este teléfono.

const KEY = 'cpn-taste'
type Taste = { a: Record<string, number>; skipped: string[] }

const artistKey = (s: string) =>
  mainArtistName(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

function read(): Taste {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || '') as Taste
    if (t && t.a && Array.isArray(t.skipped)) return t
  } catch {}
  return { a: {}, skipped: [] }
}
function write(t: Taste) {
  // Solo los artistas con algo que decir (los más marcados)
  const a = Object.fromEntries(
    Object.entries(t.a)
      .filter(([, v]) => Math.abs(v) >= 0.5)
      .sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))
      .slice(0, 400)
  )
  try {
    localStorage.setItem(KEY, JSON.stringify({ a, skipped: t.skipped.slice(0, 300) }))
  } catch {}
}

const artistOf = (v: MusicVideo) => parseTrackMeta(v).artist || v.channelTitle || ''

function bump(v: MusicVideo, by: number, skippedSong = false) {
  const name = artistOf(v)
  const k = name ? artistKey(name) : ''
  const t = read()
  // Con tope (un artista nunca queda «castigado» para siempre ni sube sin fin)
  if (k) t.a[k] = Math.max(-6, Math.min(8, (t.a[k] ?? 0) + by))
  if (skippedSong && !t.skipped.includes(v.id)) t.skipped.unshift(v.id)
  if (!skippedSong && by > 0) t.skipped = t.skipped.filter((x) => x !== v.id)
  write(t)
}

/** Puntaje del artista: lo aprendido + ♥ (cada canción con ♥ suma) */
export function artistScore(name: string, likes?: Map<string, number>): number {
  const k = artistKey(name)
  if (!k) return 0
  return (read().a[k] ?? 0) + Math.min(4, likes?.get(k) ?? 0)
}

function likedArtists(): Map<string, number> {
  const m = new Map<string, number>()
  for (const s of useMusicStore.getState().saved) {
    const k = artistKey(s.artist || artistOf(s))
    if (k) m.set(k, (m.get(k) ?? 0) + 1)
  }
  return m
}

/** Artistas que más te gustan (para variar la semilla de la radio), sin los indicados */
export function favoriteArtists(n: number, except: string[] = []): string[] {
  const likes = likedArtists()
  const ex = new Set(except.map(artistKey))
  const all = new Map<string, number>()
  for (const [k, v] of Object.entries(read().a)) all.set(k, v)
  likes.forEach((v, k) => all.set(k, (all.get(k) ?? 0) + Math.min(4, v)))
  // Nombre «bonito» del artista: el de alguna canción con ♥ o del historial
  const pretty = new Map<string, string>()
  const st = useMusicStore.getState()
  for (const s of st.saved) pretty.set(artistKey(s.artist || artistOf(s)), s.artist || artistOf(s))
  for (const h of st.history) {
    const name = h.artist || h.channelTitle
    if (name && !pretty.has(artistKey(name))) pretty.set(artistKey(name), name)
  }
  return Array.from(all.entries())
    .filter(([k, v]) => v >= 2 && !ex.has(k) && pretty.has(k))
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k]) => pretty.get(k)!)
}

/**
 * Lo que trae la radio, según tu gusto: sin canciones que saltaste ni artistas que siempre saltas;
 * los que te gustan, más adelante (intercalados, para que no queden todos juntos)
 */
export function rankForRadio(list: MusicVideo[]): MusicVideo[] {
  const t = read()
  const skipped = new Set(t.skipped)
  const likes = likedArtists()
  const scored = list
    .filter((v) => !skipped.has(v.id))
    .map((v) => ({ v, s: artistScore(artistOf(v), likes) }))
    .filter((x) => x.s > -3)
  const good = scored.filter((x) => x.s >= 1).map((x) => x.v)
  const rest = scored.filter((x) => x.s < 1).map((x) => x.v)
  const out: MusicVideo[] = []
  while (good.length || rest.length) {
    if (good.length) out.push(good.shift()!)
    if (rest.length) out.push(rest.shift()!)
    if (rest.length && !good.length) out.push(rest.shift()!)
  }
  return out
}

let started = false
/** Aprende mirando qué pasa al cambiar de canción (lo monta el reproductor) */
export function startTaste() {
  if (started || typeof window === 'undefined') return
  started = true
  let lastEnded = -1e9
  const audioEl = () => (window as unknown as { __cpnAudioEl?: () => HTMLMediaElement | null }).__cpnAudioEl?.() ?? null
  document.addEventListener(
    'ended',
    (e) => {
      if (e.target === audioEl()) lastEnded = performance.now()
    },
    true
  )
  let prev = useMusicStore.getState()
  useMusicStore.subscribe((s) => {
    const before = prev.queue[prev.currentIndex]
    const was = prev
    prev = s
    const cur = s.queue[s.currentIndex]
    if (!before || before.id === cur?.id || before.streamUrl) return
    // Cola restaurada al abrir la app: no es una decisión de la persona
    if (!was.queue.length) return
    const dur = was.duration || 0
    const listened = (was.played || 0) * dur
    if (dur < 45) return // (muy corta o sin datos: no dice nada)
    const ended = performance.now() - lastEnded < 3000 || was.played > 0.85
    if (ended) bump(before, 1)
    // Saltada: sonó al menos un poco pero menos de 30 s (no cuenta si no se pudo reproducir)
    else if (listened >= 1 && listened < 30 && was.played < 0.4) bump(before, -1.5, true)
  })
}
