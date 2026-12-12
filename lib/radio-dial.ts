// Dial FM: emisoras ordenadas por su frecuencia (como una radio de antes).
// Radio Browser no guarda la frecuencia aparte, pero casi todas las FM la llevan en el nombre
// («Frecuencia Rock 95.3», «Radio X 107,9 FM»): se saca de ahí.
import { getRadiosByCountry, searchRadios, getNearbyRadios, type RadioStation } from '@/lib/live'

export type DialStation = RadioStation & { freq: number }

const FREQ_RE = /(?:^|[^\d.,])(8[7-9]|9\d|10[0-8])[.,](\d{1,2})(?![\d])/

/** Frecuencia FM en el nombre o etiquetas (87.5 a 108.0), o null */
export function freqOf(text: string): number | null {
  const m = text.match(FREQ_RE)
  if (!m) return null
  const f = Number(`${m[1]}.${m[2]}`)
  // 107.90 → 107.9 (una cifra decimal, como en el dial)
  const r = Math.round(f * 10) / 10
  return r >= 87.5 && r <= 108 ? r : null
}

/** Lo que escribe la persona («107.9», «107,90», «1079», «107») → frecuencia o null */
export function parseFreqInput(s: string): number | null {
  const t = s.trim().replace(',', '.').replace(/\s*(fm|mhz)$/i, '')
  let f = Number(t)
  if (!isFinite(f) || !t) return null
  // «1079» → 107.9; «879» → 87.9
  if (f >= 875 && f <= 1080 && !t.includes('.')) f = f / 10
  const r = Math.round(f * 10) / 10
  return r >= 87.5 && r <= 108 ? r : null
}

const withFreq = (list: RadioStation[]): DialStation[] =>
  list.map((s) => ({ ...s, freq: freqOf(`${s.name} ${s.tags}`) })).filter((s): s is DialStation => s.freq !== null)

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Emisoras FM de un país con su frecuencia, de la más baja a la más alta. Con ubicación (GPS o la
 * aproximada de la conexión), en cada frecuencia va primero la más cercana (la misma frecuencia
 * la usan radios distintas en ciudades distintas). [freq]: además se buscan las que la tienen en el nombre.
 */
export async function getDialStations(opts: { country: string; lat?: number; lon?: number; city?: string; freq?: number | null }): Promise<DialStation[]> {
  const { country, lat, lon, city, freq } = opts
  const tasks: Promise<RadioStation[]>[] = [getRadiosByCountry(country, 3000)]
  if (lat !== undefined && lon !== undefined && isFinite(lat) && isFinite(lon)) tasks.push(getNearbyRadios(lat, lon, city, country))
  if (freq) {
    const a = freq.toFixed(1)
    tasks.push(searchRadios(a, country, 80), searchRadios(a.replace('.', ','), country, 80))
  }
  const results = await Promise.allSettled(tasks)
  const byId = new Map<string, DialStation>()
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    for (const s of withFreq(r.value)) {
      const had = byId.get(s.id)
      // (la de «cerca de mí» trae la distancia)
      if (!had || (had.distanceKm === undefined && s.distanceKm !== undefined)) byId.set(s.id, s)
    }
  }
  const c = city ? norm(city) : ''
  const local = (s: DialStation) => (c && s.city && (norm(s.city).includes(c) || c.includes(norm(s.city))) ? 0 : 1)
  const rank = new Map(Array.from(byId.keys()).map((id, i) => [id, i]))
  return Array.from(byId.values()).sort(
    (a, b) =>
      a.freq - b.freq ||
      (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999) ||
      local(a) - local(b) ||
      (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)
  )
}
