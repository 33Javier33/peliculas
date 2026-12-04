'use client'

import { useEffect, useState } from 'react'

// Teléfono acostado (pantalla ancha pero baja): el reproductor grande se arma como en YouTube
// Music (la carátula o el video ocupan todo y los controles van encima)
export const PHONE_LANDSCAPE = '(orientation: landscape) and (max-height: 520px)'

export function usePhoneLandscape(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia(PHONE_LANDSCAPE)
    const f = () => setOn(mq.matches)
    f()
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [])
  return on
}
