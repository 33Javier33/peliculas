'use client'

import { useTrackLiked } from '@/lib/track-liked'
import { useEffect, useRef, useState } from 'react'
import { Trash2, Heart, ListPlus, Check } from 'lucide-react'
import { useMusicStore } from '@/store/musicStore'
import type { MusicVideo } from '@/lib/youtube-music'

// Fila de una lista de canciones o videos: al deslizarla hacia la derecha aparecen las opciones
// Eliminar (si la lista lo permite), Guardar (Me gusta) y A la cola (suena a continuación).
// Tocar la fila abierta (o deslizar a la izquierda) la cierra. Solo queda una abierta a la vez.

const OPEN_EVENT = 'cpn-swipe-open'
const BTN = 76
let seq = 0

export default function SwipeRow({
  track,
  onRemove,
  removeLabel = 'Eliminar',
  save = true,
  queue = true,
  className = '',
  bg = 'bg-obsidian',
  children,
}: {
  /** Fondo de la fila (el mismo de la lista, para que tape las opciones) */
  bg?: string
  track: MusicVideo
  /** Eliminar de esta lista (historial, playlist, cola, Me gusta…). Sin esto no aparece */
  onRemove?: () => void
  removeLabel?: string
  /** Botón Guardar (Me gusta) */
  save?: boolean
  /** Botón A la cola */
  queue?: boolean
  className?: string
  children: React.ReactNode
}) {
  const saved = useTrackLiked(track)
  const n = (onRemove ? 1 : 0) + (save ? 1 : 0) + (queue ? 1 : 0)
  const width = n * BTN
  const [x, setX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const idRef = useRef(0)
  if (!idRef.current) idRef.current = ++seq
  const g = useRef({ sx: 0, sy: 0, base: 0, active: false, horiz: false, moved: false, pid: -1, buzz: false })
  const xRef = useRef(0)
  xRef.current = x

  // Otra fila se abrió: esta se cierra
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent<number>).detail !== idRef.current && setX(0)
    window.addEventListener(OPEN_EVENT, on)
    return () => window.removeEventListener(OPEN_EVENT, on)
  }, [])
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(null), 1600)
    return () => clearTimeout(t)
  }, [done])

  if (!n) return <div className={className}>{children}</div>

  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    g.current = { sx: e.clientX, sy: e.clientY, base: xRef.current, active: true, horiz: false, moved: false, pid: e.pointerId, buzz: false }
  }
  const onMove = (e: React.PointerEvent) => {
    const s = g.current
    if (!s.active || e.pointerId !== s.pid) return
    const dx = e.clientX - s.sx
    const dy = e.clientY - s.sy
    if (!s.horiz) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (s.active = false)
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.4) return
      // Solo hacia la derecha abre (hacia la izquierda solo cierra la que ya está abierta)
      if (dx < 0 && s.base === 0) return void (s.active = false)
      s.horiz = true
      s.moved = true
      setDragging(true)
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch {}
    }
    const nx = Math.max(0, Math.min(width + 28, s.base + dx))
    if (!s.buzz && nx > width * 0.5) {
      s.buzz = true
      try {
        navigator.vibrate?.(8)
      } catch {}
    }
    setX(nx)
  }
  const onUp = () => {
    const s = g.current
    if (!s.active) return
    s.active = false
    if (!s.horiz) return
    setDragging(false)
    const open = xRef.current > width * 0.45
    setX(open ? width : 0)
    if (open) window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: idRef.current }))
  }
  // Después de deslizar (o con la fila abierta) el toque no pone a sonar la canción
  const onClickCapture = (e: React.MouseEvent) => {
    if (g.current.moved) {
      g.current.moved = false
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (xRef.current > 0) {
      e.preventDefault()
      e.stopPropagation()
      setX(0)
    }
  }
  const act = (fn: () => void, msg?: string) => (e: React.MouseEvent) => {
    e.stopPropagation()
    fn()
    setX(0)
    if (msg) setDone(msg)
  }

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {/* Opciones (quedan detrás de la fila, a la izquierda) */}
      <div className="absolute inset-y-0 left-0 flex" style={{ width: Math.max(width, x) }} aria-hidden={x === 0}>
        {onRemove && (
          <button onClick={act(onRemove)} tabIndex={x ? 0 : -1} className="flex-1 min-w-[76px] flex flex-col items-center justify-center gap-1 bg-red-500 text-white text-[11px] font-semibold">
            <Trash2 className="w-5 h-5" />
            {removeLabel}
          </button>
        )}
        {save && (
          <button
            onClick={act(() => useMusicStore.getState().toggleSaved(track), saved ? 'Quitada de Me gusta' : 'Guardada en Me gusta')}
            tabIndex={x ? 0 : -1}
            className="flex-1 min-w-[76px] flex flex-col items-center justify-center gap-1 bg-violet-600 text-white text-[11px] font-semibold"
          >
            <Heart className={`w-5 h-5 ${saved ? 'fill-white' : ''}`} />
            {saved ? 'Quitar' : 'Guardar'}
          </button>
        )}
        {queue && (
          <button
            onClick={act(() => useMusicStore.getState().enqueue([track], true), 'Suena a continuación')}
            tabIndex={x ? 0 : -1}
            className="flex-1 min-w-[76px] flex flex-col items-center justify-center gap-1 bg-emerald-600 text-white text-[11px] font-semibold"
          >
            <ListPlus className="w-5 h-5" />A la cola
          </button>
        )}
      </div>
      {/* La fila */}
      <div
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onClickCapture={onClickCapture}
        style={{ transform: `translateX(${x}px)`, transition: dragging ? 'none' : 'transform 220ms ease-out', touchAction: 'pan-y' }}
        className={`relative ${bg}`}
      >
        {children}
        {done && (
          <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/90 text-white text-[11px] font-semibold px-2.5 py-1 shadow">
              <Check className="w-3.5 h-3.5" /> {done}
            </span>
          </span>
        )}
      </div>
    </div>
  )
}
