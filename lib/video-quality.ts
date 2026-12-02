'use client'

// Calidad de los videos (la misma elección para el reproductor de YouTube y el video «solo imagen»
// del teléfono en las apps). Se guarda en el dispositivo.

export const QUALITY_KEY = 'cpn-video-quality'
export const QUALITY_EVENT = 'cpn-video-quality'

export const VIDEO_QUALITIES = [
  { id: 'highres', label: 'Máxima', desc: 'La más alta del video (hasta 4K); usa más datos' },
  { id: 'hd1080', label: '1080p', desc: 'Full HD' },
  { id: 'hd720', label: '720p', desc: 'HD' },
  { id: 'large', label: '480p', desc: 'Liviana' },
  { id: 'medium', label: '360p', desc: 'Ahorro de datos' },
  { id: 'auto', label: 'Automática', desc: 'Según tu conexión (720p con Wi-Fi, 480p con datos)' },
] as const

export type VideoQuality = (typeof VIDEO_QUALITIES)[number]['id']

export function getVideoQuality(fallback: VideoQuality = 'auto'): VideoQuality {
  try {
    const v = localStorage.getItem(QUALITY_KEY) as VideoQuality | null
    if (v && VIDEO_QUALITIES.some((q) => q.id === v)) return v
  } catch {}
  return fallback
}

export function setVideoQuality(q: VideoQuality) {
  try {
    localStorage.setItem(QUALITY_KEY, q)
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent(QUALITY_EVENT, { detail: q }))
  } catch {}
}

export const qualityLabel = (q: VideoQuality) => VIDEO_QUALITIES.find((x) => x.id === q)?.label ?? 'Automática'

/** Alto máximo de la imagen que se pide al teléfono (app de Android) */
export function phoneVideoHeight(q: VideoQuality): number {
  if (q === 'highres') return 4320
  if (q === 'hd1080') return 1080
  if (q === 'hd720') return 720
  if (q === 'large') return 480
  if (q === 'medium') return 360
  const c = (navigator as unknown as { connection?: { type?: string; effectiveType?: string; saveData?: boolean } }).connection
  if (c?.saveData) return 360
  const cellular = c?.type === 'cellular' || c?.effectiveType === '3g' || c?.effectiveType === '2g'
  return cellular ? 480 : 720
}
