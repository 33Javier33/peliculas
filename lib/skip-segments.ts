'use client'

import { useEffect, useState } from 'react'

// Saltar las partes sin música de los videos musicales (intros habladas, escenas, finales largos),
// marcadas por la comunidad de SponsorBlock. Se puede apagar en Configuración.

const KEY = 'cpn-skip-offtopic'
const EVENT = 'cpn-skip-offtopic'

export function getSkipOfftopic(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}
export function setSkipOfftopic(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}
export function useSkipOfftopic(): boolean {
  const [on, setOn] = useState(true)
  useEffect(() => {
    const read = () => setOn(getSkipOfftopic())
    read()
    window.addEventListener(EVENT, read)
    return () => window.removeEventListener(EVENT, read)
  }, [])
  return on
}

/** [inicio, fin, duración del video marcada] en segundos */
export type Segment = [number, number, number]

const cache = new Map<string, Promise<Segment[]>>()

export function getSegments(id: string): Promise<Segment[]> {
  let p = cache.get(id)
  if (!p) {
    p = fetch(`/api/segments?id=${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : { segments: [] }))
      .then((d: { segments?: Segment[] }) => d.segments ?? [])
      .catch(() => {
        cache.delete(id)
        return [] as Segment[]
      })
    cache.set(id, p)
    if (cache.size > 200) cache.delete(cache.keys().next().value as string)
  }
  return p
}

/** Partes que sirven para esta canción: si la duración no calza (otra versión del video) o la
 *  parte es casi todo el video, no se salta nada */
export function usableSegments(segs: Segment[], duration: number): Segment[] {
  if (!isFinite(duration) || duration <= 0) return []
  return segs.filter(([s, e, d]) => (!d || Math.abs(d - duration) <= 3) && e - s < duration * 0.6 && s < duration - 1)
}

/** ¿Hay que saltar ahora? Devuelve el segundo al que ir (o null). Solo al llegar a la parte
 *  sonando (no si la persona se movió a mano dentro de ella) */
export function skipTarget(segs: Segment[], prev: number, now: number): number | null {
  for (const [s, e] of segs) {
    if (now >= s && now < e - 0.5) {
      // Llegó sonando (o es la intro del comienzo)
      if ((prev < s + 0.6 && now - prev < 2) || s < 1) return e
    }
  }
  return null
}
