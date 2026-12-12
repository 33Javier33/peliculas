/** «Artista - Canción» del título que manda una radio (vacío si es el nombre de la emisora, un aviso o una web) */
export function splitRadioTitle(raw: string, station = ''): { artist: string; song: string } {
  const t = raw.trim()
  if (t.length < 2 || (station && t.toLowerCase() === station.trim().toLowerCase()) || /https?:\/\/|www\.|^unknown|^-+$/i.test(t)) return { artist: '', song: '' }
  const k = t.indexOf(' - ')
  if (k > 0) return { artist: t.slice(0, k).trim(), song: t.slice(k + 3).trim() || t }
  return { artist: '', song: t }
}
