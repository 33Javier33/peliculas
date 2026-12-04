'use client'

import { useEffect, useState } from 'react'

// Diseño con el teléfono acostado: «ytm» (como YouTube Music: barra abajo) o «spotify» (menú y
// reproductor a la izquierda, como Spotify). Se elige en Configuración.
export type LandLayout = 'ytm' | 'spotify'
const KEY = 'cpn-land-layout'
export const LAND_EVENT = 'cpn-land-layout'

export function getLandLayout(): LandLayout {
  try {
    return localStorage.getItem(KEY) === 'spotify' ? 'spotify' : 'ytm'
  } catch {
    return 'ytm'
  }
}

export function setLandLayout(v: LandLayout) {
  try {
    localStorage.setItem(KEY, v)
  } catch {}
  window.dispatchEvent(new CustomEvent(LAND_EVENT, { detail: v }))
}

export function useLandLayout(): LandLayout {
  const [v, setV] = useState<LandLayout>('ytm')
  useEffect(() => {
    setV(getLandLayout())
    const on = (e: Event) => setV((e as CustomEvent<LandLayout>).detail)
    window.addEventListener(LAND_EVENT, on)
    return () => window.removeEventListener(LAND_EVENT, on)
  }, [])
  return v
}
