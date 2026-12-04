'use client'

import { useMusicStore } from '@/store/musicStore'

// Limpieza (una vez, y luego cada semana con lo nuevo): quita de «Escuchado recientemente» los
// videos que YouTube marca como claramente no musicales (noticias, educación, tutoriales, ciencia,
// deportes, juegos…). Venían de PulsoTube y se mezclaban en «Hecho para ti» y en la radio.
// Las categorías dudosas (Entretenimiento, Gente y blogs) se dejan: ahí también hay música.
const NOT_MUSIC = new Set(['2', '15', '17', '19', '20', '25', '26', '27', '28', '29'])
const KEY = 'cpn-history-clean'

export async function cleanHistory() {
  try {
    const last = Number(localStorage.getItem(KEY)) || 0
    if (Date.now() - last < 7 * 86400_000) return
    const st = useMusicStore.getState()
    const ids = st.history.filter((h) => /^[A-Za-z0-9_-]{11}$/.test(h.id)).map((h) => h.id).slice(0, 150)
    if (!ids.length) return localStorage.setItem(KEY, String(Date.now()))
    const bad = new Set<string>()
    for (let i = 0; i < ids.length; i += 50) {
      const r = await fetch(`/api/yt-category?ids=${ids.slice(i, i + 50).join(',')}`).then((x) => x.json()).catch(() => null)
      const cats = (r?.cats ?? {}) as Record<string, string>
      for (const [id, c] of Object.entries(cats)) if (NOT_MUSIC.has(c)) bad.add(id)
    }
    if (bad.size) useMusicStore.setState((s) => ({ history: s.history.filter((h) => !bad.has(h.id)) }))
    localStorage.setItem(KEY, String(Date.now()))
  } catch {}
}
