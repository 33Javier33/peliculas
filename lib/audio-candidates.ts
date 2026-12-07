'use client'

import { findAudioCandidates, type AudioCandidate } from '@/lib/audio-sources'
import { nativeAudioUrl } from '@/lib/native'
import { cachedYtAudio } from '@/lib/yt-audio-cache'
import { isIOS } from '@/lib/ios'

// Fuentes de audio de una canción de YouTube (las usa el reproductor y la vista previa)

// Candidatos de audio por video (compartido entre renders; las URLs duran horas)
const audioCache = new Map<string, Promise<AudioCandidate[]>>()

let audioFailStreak = 0
let audioDownUntil = 0
/** ¿Las fuentes de audio están fallando todas ahora? */
export const audioSourcesDown = () => Date.now() < audioDownUntil

/** Volver a intentar las fuentes (después de que fallaron todas) */
export function resetAudioDown(id?: string | null) {
  audioDownUntil = 0
  audioFailStreak = 0
  if (id) audioCache.delete(id)
}
export const forgetAudio = (id: string) => audioCache.delete(id)

export function loadAudioCandidates(id: string): Promise<AudioCandidate[]> {
  // App de Android: el propio teléfono saca el audio (no lo bloquea YouTube y es al instante).
  // Si falla, se sigue con las fuentes de siempre (loadWebCandidates).
  const native = nativeAudioUrl(id)
  // Dos reintentos (el teléfono puede fallar un momento, p. ej. mientras descarga otras canciones);
  // el servidor local ignora lo que va después de "?"
  // Al instante (sin esperar nada más: al bloquear el teléfono el cambio a audio no se demora). Si
  // el teléfono no logra sacar el audio, después se prueban las fuentes públicas (plan B, ver
  // handleAudioError)
  if (native) return Promise.resolve([native, `${native}?r=1`].map((url) => ({ url, mimeType: 'audio/mp4', bitrate: 160000, source: 'device' as const })))
  return loadWebCandidates(id)
}

export function loadWebCandidates(id: string): Promise<AudioCandidate[]> {
  let p = audioCache.get(id)
  if (!p) {
    // Copia guardada en el dispositivo (audio de un video ya visto): primero, al instante
    const saved = cachedYtAudio(id).catch(() => null)
    p = fetch(`/api/audio?id=${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : { candidates: [] }))
      .then((d: { candidates?: AudioCandidate[] }) => d.candidates ?? [])
      .catch(() => [] as AudioCandidate[])
      // Si el servidor no consigue fuentes (p. ej. bloqueado), lo intenta el propio navegador
      // Si el servidor no trae fuentes públicas (YouTube y los servidores públicos suelen bloquear a
      // Vercel), las busca el propio teléfono: desde su conexión normalmente sí responden
      .then((c) =>
        c.some((x) => x.source !== 'app')
          ? c
          : findAudioCandidates(id)
              .catch(() => [] as AudioCandidate[])
              .then((mine) => [...mine, ...c])
      )
      .then(async (c) => {
        const mine = await saved
        if (mine) c = [{ url: mine, mimeType: 'audio/mp4', bitrate: 130000, source: 'app' as const }, ...c]
        if (c.length === 0) {
          audioCache.delete(id)
          // Varias canciones seguidas sin audio: por un rato no se espera (se evita la demora)
          if (++audioFailStreak >= 3) audioDownUntil = Date.now() + 10 * 60 * 1000
        } else {
          audioFailStreak = 0
          audioDownUntil = 0
        }
        return c
      })
    audioCache.set(id, p)
  }
  return p
}

// Orden de las fuentes de audio. Normal: M4A primero (compatible con todo). Alta calidad:
// la de más kbps que el navegador pueda reproducir (p. ej. Opus 160 kbps).
export function orderCandidates(list: AudioCandidate[], highQuality: boolean): AudioCandidate[] {
  const canPlay = (mime: string) => {
    try {
      return document.createElement('audio').canPlayType(mime) !== ''
    } catch {
      return true
    }
  }
  const playable = list.filter((c) => canPlay(c.mimeType))
  const base = playable.length > 0 ? playable : list
  // El audio propio del servidor va al final: YouTube suele bloquearlo. En iPhone va PRIMERO:
  // Safari exige que el audio se entregue por partes exactas y algunas fuentes públicas no lo
  // cumplen (sonaban ~30 s y quedaba en silencio); el del servidor sí
  const ios = isIOS()
  const own = (c: AudioCandidate) => (c.source === 'app' ? (ios ? 0 : 1) : ios ? 1 : 0)
  return [...base].sort(
    (a, b) =>
      own(a) - own(b) ||
      (highQuality
        ? b.bitrate - a.bitrate
        : (b.mimeType === 'audio/mp4' ? 1 : 0) - (a.mimeType === 'audio/mp4' ? 1 : 0) || b.bitrate - a.bitrate)
  )
}

