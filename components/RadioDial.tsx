'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronsLeft, ChevronsRight, Loader2, Radio, ScanLine, Square, X } from 'lucide-react'
import type { DialStation } from '@/lib/radio-dial'
import { parseFreqInput } from '@/lib/radio-dial'
import { nativeRadioOn, nativeRadioWarm } from '@/lib/native-player'
import { useMusicStore } from '@/store/musicStore'

const MIN = 87.5
const MAX = 108
/** Segundos que suena cada emisora al escanear */
const SCAN_SECONDS = 7

const fmt = (f: number) => f.toFixed(1)

// Radios que la persona asignó a una frecuencia (las que no dicen su número en el nombre)
const MINE_KEY = 'cpn-dial-mine'
type Mine = { country: string; station: DialStation }
function readMine(): Mine[] {
  try {
    const v = JSON.parse(localStorage.getItem(MINE_KEY) || '[]')
    return Array.isArray(v) ? v.filter((m) => m?.station?.id && typeof m.station.freq === 'number') : []
  } catch {
    return []
  }
}
/** Las del directorio y las asignadas por ti (esas primero en su frecuencia), por frecuencia */
function mergeMine(fetched: DialStation[], mine: Mine[], country: string): DialStation[] {
  const own = mine.filter((m) => m.country === country).map((m) => m.station)
  const ownIds = new Set(own.map((s) => `${s.id}|${s.freq}`))
  const rest = fetched.filter((s) => !ownIds.has(`${s.id}|${s.freq}`))
  return [...own, ...rest].sort((a, b) => a.freq - b.freq || Number(ownIds.has(`${b.id}|${b.freq}`)) - Number(ownIds.has(`${a.id}|${a.freq}`)))
}
function writeMine(list: Mine[]) {
  try {
    localStorage.setItem(MINE_KEY, JSON.stringify(list.slice(-200)))
  } catch {}
}

/**
 * Dial FM: las emisoras de tu país por frecuencia, como una radio de antes. Se escribe el número
 * (107.9) o se busca con ◀◀ ▶▶ / Escanear. En cada frecuencia, primero la más cercana.
 * [onPlay]: hace sonar la lista (ordenada por frecuencia) desde una emisora: así «siguiente» y
 * «anterior» del reproductor también recorren el dial.
 */
export default function RadioDial({ country, onPlay, onClose }: { country: string; onPlay: (list: DialStation[], idx: number) => void; onClose: () => void }) {
  const [fetched, setFetched] = useState<DialStation[] | null>(null)
  const [mine, setMine] = useState<Mine[]>([])
  useEffect(() => setMine(readMine()), [])
  // Las del directorio y las asignadas por ti (esas primero en su frecuencia)
  const stations = useMemo(() => (fetched === null ? null : mergeMine(fetched, mine, country)), [fetched, mine, country])
  const isMine = (s: DialStation) => mine.some((m) => m.country === country && m.station.id === s.id && m.station.freq === s.freq)
  // Asignar una radio a la frecuencia que se ve
  const [assignOpen, setAssignOpen] = useState(false)
  const [assignQ, setAssignQ] = useState('')
  const [assignList, setAssignList] = useState<DialStation[] | null>(null)
  const [error, setError] = useState(false)
  const [located, setLocated] = useState<'gps' | 'ip' | 'none'>('none')
  const [freq, setFreq] = useState<number | null>(null)
  const [input, setInput] = useState('')
  const [scanning, setScanning] = useState(false)
  const scanTimer = useRef(0)
  // Frecuencia que ya se mandó a sonar (no se repite al llegar la lista)
  const wantedRef = useRef<number | null>(null)

  const current = useMusicStore((s) => (s.isVisible ? s.queue[s.currentIndex] : undefined))

  // Lista del país (con la ubicación del teléfono si da permiso; si no, la aproximada de la conexión)
  const load = useCallback(
    async (wanted?: number | null) => {
      setError(false)
      const coords = await new Promise<GeolocationCoordinates | null>((resolve) => {
        if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return resolve(null)
        navigator.geolocation.getCurrentPosition(
          (p) => resolve(p.coords),
          () => resolve(null),
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 15 * 60 * 1000 }
        )
      })
      const p = new URLSearchParams({ country })
      if (coords) {
        p.set('lat', coords.latitude.toFixed(3))
        p.set('lon', coords.longitude.toFixed(3))
      }
      if (wanted) p.set('freq', fmt(wanted))
      if (nativeRadioOn()) p.set('http', '1')
      try {
        const r = await fetch(`/api/radio/dial?${p.toString()}`)
        const d = (await r.json()) as { stations?: DialStation[]; located?: 'gps' | 'ip' | 'none' }
        if (!r.ok) throw new Error()
        setFetched(d.stations ?? [])
        setLocated(d.located ?? 'none')
      } catch {
        setError(true)
        setFetched((s) => s ?? [])
      }
    },
    [country]
  )
  useEffect(() => {
    setFetched(null)
    load()
  }, [load])

  // Frecuencias con emisora (sin repetir) y la que está sintonizada
  const freqs = useMemo(() => Array.from(new Set((stations ?? []).map((s) => s.freq))), [stations])
  const playingFreq = useMemo(() => (stations ?? []).find((s) => `radio-${s.id}` === current?.id)?.freq ?? null, [stations, current?.id])
  const shown = freq ?? playingFreq
  const atFreq = useMemo(() => (shown === null ? [] : (stations ?? []).filter((s) => s.freq === shown)), [stations, shown])

  const tune = useCallback(
    (f: number, which = 0) => {
      const list = stations ?? []
      const idx = list.findIndex((s) => s.freq === f)
      wantedRef.current = f
      setFreq(f)
      if (idx < 0) return
      const i = Math.min(idx + which, list.length - 1)
      nativeRadioWarm(list[i].url)
      onPlay(list, i)
    },
    [stations, onPlay]
  )

  /** Siguiente / anterior frecuencia con emisora */
  const seek = useCallback(
    (dir: 1 | -1) => {
      if (!freqs.length) return
      const from = shown ?? (dir > 0 ? MIN - 1 : MAX + 1)
      const next = dir > 0 ? freqs.find((f) => f > from + 0.05) ?? freqs[0] : [...freqs].reverse().find((f) => f < from - 0.05) ?? freqs[freqs.length - 1]
      tune(next)
    },
    [freqs, shown, tune]
  )

  // Escanear: suena cada emisora unos segundos y pasa a la siguiente (se detiene al tocar)
  const seekRef = useRef(seek)
  seekRef.current = seek
  useEffect(() => {
    if (!scanning) return
    seekRef.current(1)
    scanTimer.current = window.setInterval(() => seekRef.current(1), SCAN_SECONDS * 1000)
    return () => window.clearInterval(scanTimer.current)
  }, [scanning])
  useEffect(() => () => window.clearInterval(scanTimer.current), [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const f = parseFreqInput(input)
    if (f === null) return
    setScanning(false)
    setAssignOpen(false)
    wantedRef.current = null
    setFreq(f)
    // Si en la lista no hay ninguna con ese número, se buscan por nombre (pueden ser menos conocidas)
    if (!(stations ?? []).some((s) => s.freq === f)) await load(f)
  }
  // Al llegar la búsqueda de un número: suena la primera (la más cercana)
  useEffect(() => {
    if (freq === null || wantedRef.current === freq) return
    const has = (stations ?? []).some((s) => s.freq === freq)
    if (has && playingFreq !== freq) tune(freq)
  }, [freq, stations, playingFreq, tune])

  // Si una emisora no suena, el reproductor pasa sola a la siguiente (o la persona usa siguiente /
  // anterior del reproductor): el dial muestra la que de verdad suena
  const lastPlaying = useRef<number | null>(null)
  useEffect(() => {
    if (playingFreq === lastPlaying.current) return
    lastPlaying.current = playingFreq
    if (playingFreq === null || playingFreq === freq) return
    wantedRef.current = playingFreq
    setFreq(playingFreq)
  }, [playingFreq, freq])

  const pct = (f: number) => ((f - MIN) / (MAX - MIN)) * 100

  const searchAssign = async (e: React.FormEvent) => {
    e.preventDefault()
    const q = assignQ.trim()
    if (!q) return
    setAssignList(null)
    const p = new URLSearchParams({ q, country })
    if (nativeRadioOn()) p.set('http', '1')
    try {
      const r = await fetch(`/api/radio?${p.toString()}`)
      const d = (await r.json()) as { stations?: DialStation[] }
      setAssignList((d.stations ?? []).slice(0, 10))
    } catch {
      setAssignList([])
    }
  }
  const assign = (st: DialStation) => {
    if (shown === null) return
    const station = { ...st, freq: shown }
    const next = [...readMine().filter((m) => !(m.country === country && m.station.id === st.id)), { country, station }]
    writeMine(next)
    setMine(next)
    setAssignOpen(false)
    setAssignList(null)
    setAssignQ('')
    setScanning(false)
    // Suena la radio recién asignada (con la lista nueva, para que siguiente / anterior sigan el dial)
    const list = mergeMine(fetched ?? [], next, country)
    const i = list.findIndex((s) => s.id === st.id && s.freq === shown)
    wantedRef.current = shown
    setFreq(shown)
    if (i >= 0) {
      nativeRadioWarm(list[i].url)
      onPlay(list, i)
    }
  }
  const unassign = (st: DialStation) => {
    const next = readMine().filter((m) => !(m.country === country && m.station.id === st.id && m.station.freq === st.freq))
    writeMine(next)
    setMine(next)
  }

  return (
    <section className="mb-6 rounded-2xl border border-white/10 bg-gradient-to-b from-surface-2 to-surface-1 p-4 shadow-rim" aria-label="Dial FM">
      <div className="flex items-center gap-2 mb-3">
        <Radio className="w-5 h-5 text-violet-300" />
        <h2 className="text-white font-bold text-lg font-display flex-1">Dial FM</h2>
        <button onClick={onClose} className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:text-white" aria-label="Cerrar el dial">
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Pantalla del dial */}
      <div className="rounded-xl bg-black/50 border border-white/5 px-4 py-3 text-center">
        <p className="font-mono text-5xl font-bold tracking-tight text-amber-300 drop-shadow-[0_0_12px_rgba(252,211,77,0.35)] tabular-nums">
          {shown !== null ? fmt(shown) : '--.-'} <span className="text-lg text-amber-300/70">FM</span>
        </p>
        <p className="mt-1 text-sm text-slate-300 truncate min-h-[20px]">
          {stations === null
            ? 'Buscando emisoras…'
            : shown === null
              ? `${freqs.length} frecuencias con emisora · busca o escribe un número`
              : atFreq.length
                ? atFreq[0].name
                : 'Sin emisoras conocidas en esta frecuencia'}
        </p>
      </div>

      {/* Escala: cada marca es una emisora (tocar para sintonizar) */}
      <div className="relative mt-3 h-10 select-none" aria-hidden={!freqs.length}>
        <div className="absolute inset-x-0 top-1/2 h-px bg-white/15" />
        {[88, 92, 96, 100, 104, 108].map((n) => (
          <span key={n} className="absolute top-0 -translate-x-1/2 text-[10px] text-slate-500 font-mono" style={{ left: `${pct(n)}%` }}>
            {n}
          </span>
        ))}
        {freqs.map((f) => (
          <button
            key={f}
            onClick={() => (setScanning(false), tune(f))}
            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-5 flex items-center justify-center`}
            style={{ left: `${pct(f)}%` }}
            aria-label={`${fmt(f)} FM`}
          >
            <span className={`block w-[3px] h-3.5 rounded-full ${f === shown ? 'bg-amber-300' : 'bg-violet-400/70'}`} />
          </button>
        ))}
        {shown !== null && <span className="absolute top-1 bottom-0 w-0.5 bg-red-500 -translate-x-1/2 pointer-events-none shadow-[0_0_8px_rgba(239,68,68,0.8)]" style={{ left: `${pct(shown)}%` }} />}
      </div>

      {/* Controles */}
      <div className="mt-3 flex items-center gap-2">
        <button onClick={() => (setScanning(false), seek(-1))} disabled={!freqs.length} className="h-11 w-12 rounded-full bg-white/10 text-white flex items-center justify-center active:bg-white/20 disabled:opacity-40" aria-label="Emisora anterior del dial">
          <ChevronsLeft className="w-6 h-6" />
        </button>
        <button
          onClick={() => setScanning((v) => !v)}
          disabled={!freqs.length}
          className={`h-11 flex-1 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-40 ${scanning ? 'bg-amber-400 text-black' : 'bg-violet-500 text-white'}`}
        >
          {scanning ? (
            <>
              <Square className="w-4 h-4 fill-current" /> Detener
            </>
          ) : (
            <>
              <ScanLine className="w-4 h-4" /> Escanear
            </>
          )}
        </button>
        <button onClick={() => (setScanning(false), seek(1))} disabled={!freqs.length} className="h-11 w-12 rounded-full bg-white/10 text-white flex items-center justify-center active:bg-white/20 disabled:opacity-40" aria-label="Emisora siguiente del dial">
          <ChevronsRight className="w-6 h-6" />
        </button>
      </div>

      {/* Escribir la frecuencia */}
      <form onSubmit={submit} className="mt-3 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          inputMode="decimal"
          placeholder="Frecuencia, ej: 107.9"
          aria-label="Frecuencia FM"
          className="min-w-0 flex-1 bg-surface-1 border border-white/8 text-white placeholder-slate-500 rounded-full px-4 py-2.5 text-base focus:outline-none focus:border-violet-500"
        />
        <button type="submit" className="h-11 px-5 rounded-full bg-white/10 text-white text-sm font-bold active:bg-white/20">
          Sintonizar
        </button>
      </form>

      {/* Varias radios con la misma frecuencia (en distintas ciudades): la más cercana primero */}
      {(atFreq.length > 1 || atFreq.some(isMine)) && (
        <div className="mt-3">
          <p className="text-xs text-slate-400 mb-1.5">En {fmt(shown!)} FM {located !== 'none' ? '(más cercanas primero)' : ''}:</p>
          <div className="flex flex-col gap-1">
            {atFreq.slice(0, 8).map((s, i) => (
              <button
                key={s.id}
                onClick={() => (setScanning(false), tune(s.freq, i))}
                className={`text-left px-3 py-2 rounded-lg text-sm truncate ${`radio-${s.id}` === current?.id ? 'bg-violet-500/20 text-violet-200' : 'bg-white/5 text-slate-200'}`}
              >
                {s.name}
                {isMine(s) && (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => (e.stopPropagation(), unassign(s))}
                    className="ml-2 text-[11px] text-amber-300/80 underline"
                  >
                    asignada por ti · quitar
                  </span>
                )}
                <span className="text-slate-500">
                  {[s.city, s.distanceKm !== undefined ? `a ${s.distanceKm} km` : ''].filter(Boolean).length ? ` · ${[s.city, s.distanceKm !== undefined ? `a ${s.distanceKm} km` : ''].filter(Boolean).join(' · ')}` : ''}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Falta la radio de este número: se busca y se asigna (queda guardado en este teléfono) */}
      {shown !== null && stations !== null && (
        <div className="mt-3">
          {!assignOpen ? (
            <button onClick={() => setAssignOpen(true)} className="text-xs text-violet-300 underline">
              {atFreq.length ? `¿Falta tu radio de ${fmt(shown)}? Asígnala` : `¿Sabes qué radio es ${fmt(shown)}? Búscala y asígnala a este número`}
            </button>
          ) : (
            <div className="rounded-xl bg-white/5 p-3">
              <form onSubmit={searchAssign} className="flex gap-2">
                <input
                  value={assignQ}
                  onChange={(e) => setAssignQ(e.target.value)}
                  placeholder="Nombre de la radio"
                  aria-label={`Radio para ${fmt(shown)} FM`}
                  autoFocus
                  className="min-w-0 flex-1 bg-surface-1 border border-white/8 text-white placeholder-slate-500 rounded-full px-4 py-2 text-base focus:outline-none focus:border-violet-500"
                />
                <button type="submit" className="h-10 px-4 rounded-full bg-violet-500 text-white text-sm font-bold">
                  Buscar
                </button>
              </form>
              {assignList === null && assignQ && <p className="mt-2 text-xs text-slate-500">Escribe el nombre y toca Buscar</p>}
              {assignList?.length === 0 && <p className="mt-2 text-xs text-slate-400">No se encontró. Prueba con otra parte del nombre.</p>}
              <div className="mt-2 flex flex-col gap-1">
                {(assignList ?? []).map((st) => (
                  <button key={st.id} onClick={() => assign(st)} className="text-left px-3 py-2 rounded-lg bg-white/5 text-sm text-slate-200 truncate active:bg-white/10">
                    {st.name}
                    {st.city ? <span className="text-slate-500"> · {st.city}</span> : null}
                    <span className="text-violet-300"> · asignar a {fmt(shown)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {stations === null && (
        <div className="mt-3 flex justify-center">
          <Loader2 className="w-5 h-5 text-violet-400 animate-spin" />
        </div>
      )}
      {error && <p className="mt-3 text-xs text-red-400">No se pudieron cargar las emisoras del dial. Intenta de nuevo.</p>}
      <p className="mt-3 text-[11px] text-slate-500">
        La frecuencia se toma del nombre de cada emisora en el directorio de radios por internet: puede faltar alguna o no coincidir con la de tu ciudad.
      </p>
    </section>
  )
}
