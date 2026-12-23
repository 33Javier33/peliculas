'use client'

import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, Search, CheckCircle2, Loader2, Copy, Calendar, AlertTriangle } from 'lucide-react'

// Panel de administración → Errores: uno por uno, del más nuevo al más antiguo, separados por día.
// Se elige el día (o los últimos 7 / 30 días), se filtra por app, por tipo o por texto, y cada error
// dice en palabras simples qué pasó y qué hacer. El detalle técnico queda guardado más abajo.

type Caso = {
  id: number
  at: string
  app: string
  version: string
  cuenta: string
  device: string
  pagina: string
  online: boolean
  donde: string
  mensaje: string
  tipo: string
  titulo: string
  causa: string
  solucion: string
  grave: boolean
  resuelto: string | null
}

type Rango = 'hoy' | 'ayer' | '7' | '30' | 'dia'

const APP: Record<string, string> = { media: 'PulsoMedia', music: 'PulsoMusic', web: 'Web' }
const appName = (a: string) => APP[a] ?? a

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function range(r: Rango, dia: string): [Date, Date] {
  const today = startOfDay(new Date())
  if (r === 'hoy') return [today, addDays(today, 1)]
  if (r === 'ayer') return [addDays(today, -1), today]
  if (r === '7') return [addDays(today, -6), addDays(today, 1)]
  if (r === '30') return [addDays(today, -29), addDays(today, 1)]
  const [y, m, d] = dia.split('-').map(Number)
  const start = y ? new Date(y, m - 1, d) : today
  return [start, addDays(start, 1)]
}

const hora = (t: string) => new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const diaLargo = (t: string) => {
  const d = startOfDay(new Date(t))
  const today = startOfDay(new Date())
  const txt = d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (+d === +today) return `Hoy · ${txt}`
  if (+d === +addDays(today, -1)) return `Ayer · ${txt}`
  return txt.charAt(0).toUpperCase() + txt.slice(1)
}

/** «Corte de 1.5 s al volver a la app · -12.3 app escondida; -0.4 app a la vista» → resumen y pasos */
function cutLog(mensaje: string): { resumen: string; pasos: { hace: string; que: string }[] } | null {
  const i = mensaje.indexOf(' · ')
  if (i < 0) return null
  const pasos = mensaje
    .slice(i + 3)
    .split('; ')
    .map((x) => {
      const m = x.match(/^-(\d+(?:\.\d+)?)\s+(.*)$/)
      return m ? { hace: `hace ${m[1]} s`, que: m[2] } : { hace: '', que: x }
    })
    .filter((x) => x.que)
  return { resumen: mensaje.slice(0, i), pasos }
}

function ErrorRow({ c, onMark }: { c: Caso; onMark: (tipo: string, nota: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const log = c.donde === 'corte-al-volver' ? cutLog(c.mensaje) : null
  const copy = () => {
    const txt = `${diaLargo(c.at)} ${hora(c.at)} · ${appName(c.app)} ${c.version}\n${c.titulo}\n${c.mensaje}${c.pagina ? `\nPágina: ${c.pagina}` : ''}`
    navigator.clipboard?.writeText(txt).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      },
      () => {}
    )
  }
  return (
    <li className={`rounded-xl border ${c.resuelto ? 'border-emerald-400/20 bg-emerald-500/5 opacity-70' : c.grave ? 'border-red-400/25 bg-red-500/5' : 'border-white/10 bg-surface-2/40'}`}>
      <button onClick={() => setOpen(!open)} className="w-full text-left px-3 py-2.5 flex items-start gap-3">
        <span className="shrink-0 w-[68px] text-xs font-semibold text-white tabular-nums pt-0.5">{hora(c.at)}</span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-white">
            {c.grave && !c.resuelto && <AlertTriangle className="w-3.5 h-3.5 text-red-300 shrink-0" />}
            {c.resuelto && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />}
            <span className="truncate">{c.titulo}</span>
          </span>
          <span className="block text-[11px] text-slate-400 truncate">
            {appName(c.app)} {c.version} · {c.cuenta || `sin cuenta (disp. ${c.device.slice(0, 6)})`}
            {!c.online && <span className="text-amber-300"> · sin internet</span>}
          </span>
          {log && !open && <span className="block text-[11px] text-slate-300 truncate">{log.resumen}</span>}
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 mt-0.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3 text-xs leading-relaxed space-y-2">
          <p className="text-slate-300">
            <b className="text-slate-100">Qué pasó:</b> {c.causa}
          </p>
          <p className="text-slate-300">
            <b className="text-slate-100">Qué hacer:</b> {c.solucion}
          </p>
          {log ? (
            <div className="rounded-lg bg-black/30 border border-white/8 p-2">
              <p className="text-slate-100 font-semibold mb-1">{log.resumen}</p>
              <p className="text-slate-400 mb-1">Lo que hizo el reproductor antes del corte:</p>
              <ol className="space-y-0.5">
                {log.pasos.map((x, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="shrink-0 w-[78px] text-slate-500 tabular-nums">{x.hace}</span>
                    <span className="text-slate-200">{x.que}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <div className="rounded-lg bg-black/30 border border-white/8 p-2">
              <p className="text-slate-400">Mensaje técnico:</p>
              <p className="text-slate-200 break-words font-mono text-[11px]">{c.mensaje}</p>
            </div>
          )}
          <p className="text-slate-500">
            {diaLargo(c.at)} {hora(c.at)} · origen: {c.donde || '—'}
            {c.pagina && ` · página: ${c.pagina}`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={copy} className="inline-flex items-center gap-1 rounded-lg bg-white/8 px-2.5 py-1.5 text-slate-200">
              <Copy className="w-3.5 h-3.5" /> {copied ? 'Copiado' : 'Copiar'}
            </button>
            {c.resuelto ? (
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" /> Resuelto: {c.resuelto}
              </span>
            ) : (
              <>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (qué se hizo)" className="flex-1 min-w-[140px] rounded-lg bg-black/30 border border-white/10 px-2.5 py-1.5 text-white placeholder:text-slate-500" />
                <button
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true)
                    await onMark(c.tipo, note)
                    setSaving(false)
                  }}
                  title="Marca como resueltos todos los errores de este tipo ocurridos hasta ahora"
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 text-emerald-200 px-2.5 py-1.5 font-semibold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Marcar resuelto
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </li>
  )
}

export default function AdminErrors({ token }: { token: string | null }) {
  const [rango, setRango] = useState<Rango>('7')
  const [dia, setDia] = useState(() => isoDay(new Date()))
  const [app, setApp] = useState('')
  const [tipo, setTipo] = useState('')
  const [q, setQ] = useState('')
  const [verResueltos, setVerResueltos] = useState(false)
  const [list, setList] = useState<Caso[] | null>(null)
  const [tope, setTope] = useState(false)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!token) return
    const [desde, hasta] = range(rango, dia)
    setLoading(true)
    const r = (await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, action: 'errores', desde: desde.toISOString(), hasta: hasta.toISOString() }),
    })
      .then((x) => x.json())
      .catch(() => ({ ok: false, error: 'Sin conexión' }))) as { ok: boolean; error?: string; errores?: Caso[]; tope?: boolean }
    setLoading(false)
    if (!r.ok) {
      setErr(r.error || 'No se pudo cargar')
      return
    }
    setErr('')
    setList(r.errores ?? [])
    setTope(!!r.tope)
  }, [token, rango, dia])
  useEffect(() => {
    load()
  }, [load])

  const mark = async (t: string, nota: string) => {
    await fetch('/api/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, action: 'resolver', mensaje: t, nota }) }).catch(() => {})
    await load()
  }

  const all = list ?? []
  const base = all.filter((c) => (verResueltos || !c.resuelto) && (!app || c.app === app))
  // Tipos del período (para filtrar), del que más se repite al que menos
  const count = new Map<string, number>()
  for (const c of base) count.set(c.titulo, (count.get(c.titulo) ?? 0) + 1)
  const tipos = Array.from(count.entries()).sort((a, b) => b[1] - a[1])
  const needle = q.trim().toLowerCase()
  const shown = base.filter(
    (c) => (!tipo || c.titulo === tipo) && (!needle || `${c.titulo} ${c.mensaje} ${c.cuenta} ${c.pagina} ${c.version}`.toLowerCase().includes(needle))
  )
  // Separados por día (la lista ya viene del más nuevo al más antiguo)
  const days: { key: string; label: string; items: Caso[] }[] = []
  for (const c of shown) {
    const key = isoDay(new Date(c.at))
    if (days[days.length - 1]?.key !== key) days.push({ key, label: diaLargo(c.at), items: [] })
    days[days.length - 1].items.push(c)
  }
  const resueltosOcultos = all.filter((c) => c.resuelto && (!app || c.app === app)).length

  const chip = (on: boolean) => `px-3 py-1 rounded-full text-xs font-semibold ${on ? 'bg-white text-black' : 'bg-surface-2 text-slate-300'}`

  return (
    <div>
      {/* Fecha */}
      <div className="flex flex-wrap items-center gap-1.5 mb-2">
        {(
          [
            ['hoy', 'Hoy'],
            ['ayer', 'Ayer'],
            ['7', 'Últimos 7 días'],
            ['30', 'Últimos 30 días'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setRango(k)} className={chip(rango === k)}>
            {l}
          </button>
        ))}
        <label className={`${chip(rango === 'dia')} inline-flex items-center gap-1.5 cursor-pointer`}>
          <Calendar className="w-3.5 h-3.5" />
          <input
            type="date"
            value={dia}
            max={isoDay(new Date())}
            onChange={(e) => {
              if (!e.target.value) return
              setDia(e.target.value)
              setRango('dia')
            }}
            className="bg-transparent outline-none [color-scheme:dark] text-xs"
            aria-label="Elegir un día"
          />
        </label>
        {loading && <Loader2 className="w-4 h-4 text-slate-400 animate-spin" />}
      </div>

      {/* App, texto y resueltos */}
      <div className="flex flex-wrap items-center gap-1.5 mb-2">
        {(
          [
            ['', 'Todas las apps'],
            ['music', 'PulsoMusic'],
            ['media', 'PulsoMedia'],
            ['web', 'Web'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setApp(k)} className={chip(app === k)}>
            {l}
          </button>
        ))}
        <label className="flex-1 min-w-[160px] inline-flex items-center gap-1.5 rounded-full bg-surface-2 border border-white/10 px-3 py-1">
          <Search className="w-3.5 h-3.5 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar (texto, usuario, versión)" className="flex-1 min-w-0 bg-transparent outline-none text-xs text-white placeholder:text-slate-500" />
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
          <input type="checkbox" checked={verResueltos} onChange={(e) => setVerResueltos(e.target.checked)} /> Ver resueltos{resueltosOcultos ? ` (${resueltosOcultos})` : ''}
        </label>
      </div>

      {/* Tipos */}
      {tipos.length > 1 && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          <button onClick={() => setTipo('')} className={chip(!tipo)}>
            Todos ({base.length})
          </button>
          {tipos.map(([t, n]) => (
            <button key={t} onClick={() => setTipo(tipo === t ? '' : t)} className={chip(tipo === t)}>
              {t} ({n})
            </button>
          ))}
        </div>
      )}

      {err && <p className="rounded-lg bg-red-500/10 border border-red-400/30 text-red-200 text-xs p-2 mb-2">{err}</p>}
      {list && !shown.length && <p className="text-slate-400 text-sm py-2">Ningún error en estas fechas{app || tipo || needle ? ' con estos filtros' : ''}.</p>}

      <div className="space-y-4 max-h-[900px] overflow-y-auto pr-1">
        {days.map((d) => (
          <div key={d.key}>
            <p className="sticky top-0 z-10 bg-surface-1 py-1 text-xs font-bold text-slate-200">
              {d.label} <span className="font-normal text-slate-500">· {d.items.length} {d.items.length === 1 ? 'error' : 'errores'}</span>
            </p>
            <ul className="mt-1 space-y-1.5">
              {d.items.map((c) => (
                <ErrorRow key={c.id} c={c} onMark={mark} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      {tope && <p className="mt-2 text-[11px] text-amber-300">Se muestran los 1500 más recientes de estas fechas: elige un día para ver el resto.</p>}
    </div>
  )
}
