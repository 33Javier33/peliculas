'use client'

import { useEffect, useState } from 'react'
import { cachedJson } from '@/lib/client-cache'
import { loadYtSocial } from '@/lib/yt-social'

// Capítulos de un video (como YouTube): en conciertos y videos largos la descripción, o un
// comentario destacado, trae la lista de canciones con su minuto («0:00 Intro», «4:32 Nemo»…).
// Con eso se sabe qué canción suena y se puede saltar a cualquiera.

export interface Chapter {
  start: number
  title: string
}

const TS = /(?:^|[\s([])((?:\d{1,2}:)?\d{1,2}:\d{2})(?=$|[\s)\]\-–—|.:,])/

function toSec(t: string): number {
  const p = t.split(':').map(Number)
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]
}

/** Lista de canciones con su minuto dentro de un texto (al menos 3, en orden) */
export function parseChapters(text: string, duration = 0): Chapter[] {
  const out: Chapter[] = []
  for (const raw of (text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const m = TS.exec(line)
    if (!m) continue
    const start = toSec(m[1])
    // El título: el resto de la línea sin el minuto, numeración ni separadores
    let title = line.replace(m[1], ' ').replace(/^[\s\d.)#-]*(?=\D)/, '').replace(/[[\]()]/g, ' ').replace(/^[\s\-–—|:.]+|[\s\-–—|:.]+$/g, '').replace(/\s{2,}/g, ' ').trim()
    if (!title) title = `Parte ${out.length + 1}`
    if (title.length > 90) title = title.slice(0, 90) + '…'
    if (duration && start >= duration) continue
    out.push({ start, title })
  }
  // Tienen que ir en orden y ser varias (si no, eran minutos sueltos en un texto)
  const sorted = out.filter((c, i) => i === 0 || c.start > out[i - 1].start)
  if (sorted.length < 3 || sorted.length < out.length * 0.7) return []
  if (sorted[0].start > 0) sorted.unshift({ start: 0, title: 'Inicio' })
  return sorted
}

/** Capítulo que suena en este segundo */
export function chapterAt(ch: Chapter[], t: number): number {
  let i = -1
  for (let k = 0; k < ch.length; k++) if (ch[k].start <= t + 0.5) i = k
  return i
}

const memo = new Map<string, Chapter[]>()

/** Capítulos de un video de YouTube: de la descripción o, si no, de los comentarios destacados */
export function useChapters(ytId: string | null | undefined, duration = 0): Chapter[] {
  const [ch, setCh] = useState<Chapter[]>(() => (ytId && memo.get(ytId)) || [])
  useEffect(() => {
    if (!ytId || !/^[A-Za-z0-9_-]{11}$/.test(ytId)) return setCh([])
    const hit = memo.get(ytId)
    if (hit) return setCh(hit)
    setCh([])
    let alive = true
    ;(async () => {
      const d = await cachedJson<{ items?: { snippet?: { description?: string } }[] }>(`/api/youtube/details?ids=${ytId}`, 7 * 86400_000, (x) => !!x?.items?.length).catch(() => null)
      let list = parseChapters(d?.items?.[0]?.snippet?.description || '', duration)
      if (!list.length) {
        const s = await loadYtSocial(ytId).catch(() => null)
        for (const c of s?.comments ?? []) {
          const l = parseChapters(c.text, duration)
          if (l.length > list.length) list = l
        }
      }
      memo.set(ytId, list)
      if (alive) setCh(list)
    })()
    return () => {
      alive = false
    }
  }, [ytId]) // eslint-disable-line react-hooks/exhaustive-deps
  return ch
}

export const fmtTime = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`
}
