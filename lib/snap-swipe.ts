'use client'

import { useEffect, type RefObject } from 'react'

/**
 * Deslizar de a un video (Shorts y Videos): un gesto claro hacia arriba o abajo SIEMPRE pasa al
 * siguiente o al anterior. El desplazamiento normal de la pantalla volvía al mismo video si el dedo
 * recorría menos de la mitad (o si el toque caía sobre el video y el teléfono no lo movía): se
 * sentía como que «no desliza». Si el desplazamiento propio ya lo llevó, no se hace nada.
 */
export function useSnapSwipe(ref: RefObject<HTMLElement>, enabled = true) {
  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    let y0 = 0
    let x0 = 0
    let t0 = 0
    let from = -1
    let multi = false
    let timer = 0
    const h = () => Math.max(1, el.clientHeight)
    const index = () => Math.round(el.scrollTop / h())
    const start = (e: TouchEvent) => {
      window.clearTimeout(timer)
      multi = e.touches.length > 1
      const t = e.touches[0]
      y0 = t.clientY
      x0 = t.clientX
      t0 = performance.now()
      from = index()
    }
    const end = (e: TouchEvent) => {
      if (multi || from < 0) return
      const t = e.changedTouches[0]
      const dy = y0 - t.clientY
      const dx = x0 - t.clientX
      const dt = Math.max(1, performance.now() - t0)
      // Vertical, de al menos 40 px y rápido o de un cuarto de pantalla
      if (Math.abs(dy) < 40 || Math.abs(dy) < Math.abs(dx) * 1.2) return
      if (Math.abs(dy) < h() * 0.25 && Math.abs(dy) / dt < 0.25) return
      const last = Math.max(0, Math.round((el.scrollHeight - h()) / h()))
      const target = Math.min(last, Math.max(0, from + (dy > 0 ? 1 : -1)))
      const was = from
      if (target === was) return
      // Se deja actuar al desplazamiento propio; si volvió al mismo video, se lleva al que sigue
      timer = window.setTimeout(() => {
        const now = el.scrollTop / h()
        if (Math.round(now) === was && Math.abs(now - was) < 0.5) el.scrollTo({ top: target * h(), behavior: 'smooth' })
      }, 380)
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchend', end, { passive: true })
    return () => {
      window.clearTimeout(timer)
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchend', end)
    }
  }, [ref, enabled])
}
