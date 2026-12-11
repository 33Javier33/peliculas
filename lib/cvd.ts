'use client'

// Corrección de color para daltonismo (verde y café: deuteranomalía). Dos partes:
// - La app: los verdes y rojos de estado pasan a azul y naranja (globals.css, html[data-cvd])
// - Videos, fotos y carátulas: un filtro que corrige sus colores en vivo (#cpn-cvd-*)
// Se aplica antes de que se dibuje la página (SPLASH_SCRIPT), sin parpadeo.

export type CvdMode = 'off' | 'suave' | 'fuerte'
const KEY = 'cpn-cvd'
const MEDIA_KEY = 'cpn-cvd-media'

export function getCvd(): CvdMode {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'suave' || v === 'fuerte' ? v : 'off'
  } catch {
    return 'off'
  }
}
export function getCvdMedia(): boolean {
  try {
    return localStorage.getItem(MEDIA_KEY) !== '0'
  } catch {
    return true
  }
}
export function applyCvd(mode: CvdMode, media: boolean) {
  try {
    localStorage.setItem(KEY, mode)
    localStorage.setItem(MEDIA_KEY, media ? '1' : '0')
  } catch {}
  const html = document.documentElement
  if (mode === 'off') html.removeAttribute('data-cvd')
  else html.setAttribute('data-cvd', mode)
  if (media) html.setAttribute('data-cvd-media', '')
  else html.removeAttribute('data-cvd-media')
}
