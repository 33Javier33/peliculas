'use client'

import { useEffect } from 'react'
import { useEqStore } from '@/store/eqStore'
import { useMusicStore, parseTrackMeta } from '@/store/musicStore'
import { artistGenres } from '@/lib/artist-radio'
import type { MusicVideo } from '@/lib/youtube-music'

// Ecualizador automático: con cada canción busca el género del artista (MusicBrainz e iTunes,
// guardado 7 días en el teléfono) y pone el preajuste que le queda: suena rock → «Rock», pasa a
// electrónica → «Electrónica», vuelve al rock → «Rock» otra vez.

const RULES: [RegExp, string, string][] = [
  [/classical|cl[aá]sica|orchestr|orquest|opera|baroque|barroc|symphon|sinf[oó]n|chamber/, 'classical', 'Clásica'],
  [/jazz|blues|bossa|swing|soul|funk/, 'jazz', 'Jazz'],
  [/metal|rock|punk|grunge|alternative|alternativ|hardcore|emo\b|shoegaze/, 'rock', 'Rock'],
  [/electr[oó]n|edm|house|techno|trance|dance|dubstep|drum and bass|drum & bass|dnb|synth|disco|garage|ambient|idm|breakbeat|hardstyle/, 'electronic', 'Electrónica'],
  [/hip[- ]?hop|\brap\b|trap|r&b|rnb|drill|grime/, 'hiphop', 'Hip hop'],
  [/reggaet[oó]n|latin|latino|salsa|cumbia|bachata|urbano|dembow|merengue|reggae|dancehall|tropical|vallenato|corrido|regional mexican|banda|ranchera|tango|samba|forr[oó]|axé/, 'latin', 'Latina'],
  [/acoustic|ac[uú]stic|folk|singer|songwriter|cantautor|country|bolero|trova|ballad|balada|bluegrass/, 'acoustic', 'Acústico'],
  [/pop|k-pop|j-pop|indie/, 'pop', 'Pop'],
]

/** Preajuste para una lista de géneros (en orden de importancia): el primero que se reconoce */
export function presetForGenres(genres: string[]): { id: string; label: string } | null {
  for (const g of genres) {
    const s = g.toLowerCase()
    for (const [re, id, label] of RULES) if (re.test(s)) return { id, label }
  }
  return null
}

const artistOf = (t: MusicVideo) => (parseTrackMeta(t).artist || t.channelTitle || '').trim()

/** Se monta una vez (en el reproductor) */
export function useAutoEq() {
  const auto = useEqStore((s) => s.auto)
  const enabled = useEqStore((s) => s.enabled)
  const track = useMusicStore((s) => s.queue[s.currentIndex])
  const id = track?.id
  useEffect(() => {
    // (Las radios en vivo no cambian: tocan de todo)
    if (!auto || !enabled || !track || track.streamUrl) return
    const artist = artistOf(track)
    if (!artist) return
    let alive = true
    artistGenres(artist)
      .then((g) => {
        if (!alive || !useEqStore.getState().auto) return
        const p = presetForGenres(g)
        // Sin género conocido: sonido normal (no se queda el de la canción anterior)
        useEqStore.getState().applyAuto(p?.id ?? 'flat', p ? p.label : null)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, enabled, id])
}
