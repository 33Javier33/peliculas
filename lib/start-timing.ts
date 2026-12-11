'use client'

import { useMusicStore } from '@/store/musicStore'
import { getNative } from '@/lib/native'

// Velocidad de arranque: cuánto tarda en sonar una canción desde que se toca (o desde que termina
// la anterior). Se guarda en este teléfono para compararla con otras apps (Configuración)

export type StartTime = {
  title: string
  ms: number
  /** Al terminar la anterior (pasa sola) o tocada por la persona */
  auto: boolean
  at: number
  /** Medición del teléfono (APK nueva): de dónde salió y cuánto tardó cada etapa */
  source?: 'precargada' | 'red'
  resolveMs?: number
  resolvedCached?: boolean
  netMs?: number
}

export const START_TIMES_KEY = 'cpn-start-times'
export const START_TIMES_EVENT = 'cpn-start-times'

export function readStartTimes(): StartTime[] {
  try {
    return JSON.parse(localStorage.getItem(START_TIMES_KEY) || '[]') as StartTime[]
  } catch {
    return []
  }
}

export function clearStartTimes() {
  try {
    localStorage.removeItem(START_TIMES_KEY)
  } catch {}
  window.dispatchEvent(new Event(START_TIMES_EVENT))
}

const audioEl = () => (window as unknown as { __cpnAudioEl?: () => HTMLMediaElement | null }).__cpnAudioEl?.() ?? null

let started = false
/** Se activa una vez (lo monta el reproductor) */
export function startTiming() {
  if (started || typeof window === 'undefined') return
  started = true
  let pending: { id: string; title: string; t0: number; auto: boolean } | null = null
  let lastEnded = -1e9
  let lastTap = -1e9
  document.addEventListener('pointerup', () => (lastTap = performance.now()), true)
  const begin = (id: string, title: string) => {
    // Con la pantalla apagada suena el reproductor del teléfono (no se mide aquí)
    if (document.visibilityState === 'hidden') return void (pending = null)
    const now = performance.now()
    const auto = now - lastEnded < 3000
    // Solo arranques pedidos con un toque o al terminar la anterior (no la reanudación al abrir la
    // app, ni los botones del auto o de los audífonos)
    if (!auto && now - lastTap > 2500) return void (pending = null)
    // Desde el toque (lo que se siente al usar la app)
    pending = { id, title, t0: auto ? now : lastTap, auto }
  }
  let prev = useMusicStore.getState()
  useMusicStore.subscribe((s) => {
    const cur = s.queue[s.currentIndex]
    const before = prev.queue[prev.currentIndex]
    const wasPlaying = prev.isPlaying
    const prev0Ready = prev.queue.length > 0
    prev = s
    if (!cur || !s.isPlaying) {
      if (!s.isPlaying) pending = null
      return
    }
    // (Al abrir la app se restaura la cola guardada: eso no es un arranque tocado)
    if (!prev0Ready) return
    // Otra canción (sonando) o play sobre una que aún no está cargada
    if (cur.id !== before?.id) begin(cur.id, cur.title)
    else if (!wasPlaying) {
      const a = audioEl()
      if (a && a.readyState < 3) begin(cur.id, cur.title)
    }
  })
  document.addEventListener(
    'ended',
    (e) => {
      if (e.target === audioEl()) lastEnded = performance.now()
    },
    true
  )
  document.addEventListener(
    'playing',
    (e) => {
      const p = pending
      if (!p || e.target !== audioEl()) return
      const s = useMusicStore.getState()
      if (s.queue[s.currentIndex]?.id !== p.id) return
      pending = null
      const ms = Math.round(performance.now() - p.t0)
      if (ms > 60000 || document.visibilityState === 'hidden') return
      const entry: StartTime = { title: p.title, ms, auto: p.auto, at: Date.now() }
      try {
        const raw = (getNative() as unknown as { startInfo?: (id: string) => string } | null)?.startInfo?.(p.id)
        const n = raw ? (JSON.parse(raw) as { source: 'precargada' | 'red'; resolveMs: number; resolvedCached: boolean; netMs: number; at: number }) : null
        // Solo si es de este arranque (no de una vez anterior de la misma canción)
        if (n && Date.now() - n.at < ms + 5000) Object.assign(entry, { source: n.source, resolveMs: n.resolveMs, resolvedCached: n.resolvedCached, netMs: n.netMs })
      } catch {}
      try {
        localStorage.setItem(START_TIMES_KEY, JSON.stringify([entry, ...readStartTimes()].slice(0, 30)))
      } catch {}
      window.dispatchEvent(new Event(START_TIMES_EVENT))
    },
    true
  )
}
