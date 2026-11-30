'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, Smartphone, UserRound, Search, Music2, FileText } from 'lucide-react'

// Panel de administración: cada dispositivo (con y sin cuenta) con su equipo, desde dónde se conecta
// (idioma y zona horaria), cuánto lo usa, qué escuchó y qué páginas visitó.

export type Equipo = {
  device: string
  app: string
  version: string
  cuenta: string
  primeraVez: string
  ultimaVez: string
  dias: number
  dias30: number
  conexiones30: number
  canciones30: number
  ultimasCanciones: string[] | null
  paginas: { pagina: string; titulo: string; veces: number; ultima: string }[] | null
  perfil: { modelo: string; sistema: string; navegador: string; pantalla: string; idioma: string; pais: string; zona: string; red: string; memoria: string; tema: string; actualizado: string } | null
}

const APP: Record<string, string> = { media: 'PulsoMedia', music: 'PulsoMusic', web: 'Web' }
const fmt = (t: string) => {
  const d = new Date(t)
  return isNaN(+d) ? '—' : d.toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
const flag = (cc: string) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(127397 + cc.charCodeAt(0), 127397 + cc.charCodeAt(1)) : '')
const PAGE: [RegExp, string][] = [
  [/^\/movie\//, 'Película'],
  [/^\/tv\//, 'Serie'],
  [/^\/music\/artist\//, 'Artista'],
  [/^\/music\/album\//, 'Álbum'],
  [/^\/music\/radio/, 'Radio del artista'],
  [/^\/music\/videos/, 'Videos'],
  [/^\/music\/library/, 'Biblioteca'],
  [/^\/music\/me-gusta/, 'Me gusta'],
  [/^\/music/, 'Música'],
  [/^\/radio/, 'Radios'],
  [/^\/search/, 'Búsqueda'],
  [/^\/settings|^\/configuracion/, 'Configuración'],
  [/^\/$/, 'Inicio'],
]
const kind = (p: string) => PAGE.find(([r]) => r.test(p))?.[1] ?? 'Página'

export default function AdminDevices({ equipos, sqlV5 }: { equipos: Equipo[]; sqlV5: boolean }) {
  const [who, setWho] = useState<'todos' | 'sin' | 'con'>('sin')
  const [app, setApp] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return equipos.filter(
      (e) =>
        (who === 'todos' || (who === 'con' ? !!e.cuenta : !e.cuenta)) &&
        (!app || e.app === app) &&
        (!s ||
          [e.cuenta, e.device, e.perfil?.modelo, e.perfil?.sistema, e.perfil?.zona, e.perfil?.pais, ...(e.paginas ?? []).map((p) => p.titulo), ...(e.ultimasCanciones ?? [])]
            .join(' ')
            .toLowerCase()
            .includes(s))
    )
  }, [equipos, who, app, q])
  const sin = equipos.filter((e) => !e.cuenta).length

  if (!sqlV5)
    return (
      <p className="text-amber-200 text-sm">
        Falta ejecutar el bloque <b>v5</b> de supabase-migrations.sql en Supabase para ver el detalle de cada dispositivo.
      </p>
    )

  return (
    <div>
      <p className="text-slate-400 text-xs mb-3">
        {equipos.length} dispositivos en los últimos 60 días · {sin} sin cuenta · {equipos.length - sin} con cuenta. El equipo y las páginas se anotan desde que se
        ejecutó el SQL v5 (cada dispositivo aparece completo al abrir la app o la web).
      </p>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex p-0.5 rounded-full bg-white/5 border border-white/10 text-xs font-semibold">
          {(
            [
              ['sin', 'Sin cuenta'],
              ['con', 'Con cuenta'],
              ['todos', 'Todos'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => setWho(k)} className={`px-3 py-1.5 rounded-full ${who === k ? 'bg-white text-black' : 'text-slate-300'}`}>
              {l}
            </button>
          ))}
        </div>
        <select value={app} onChange={(e) => setApp(e.target.value)} className="h-8 rounded-full bg-white/5 border border-white/10 px-3 text-xs text-slate-200">
          <option value="">Todas las apps</option>
          <option value="media">PulsoMedia</option>
          <option value="music">PulsoMusic</option>
          <option value="web">Web</option>
        </select>
        <label className="flex-1 min-w-[160px] h-8 flex items-center gap-2 rounded-full bg-white/5 border border-white/10 px-3">
          <Search className="w-3.5 h-3.5 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar modelo, país, película, canción…" className="flex-1 min-w-0 bg-transparent text-xs text-white outline-none" />
        </label>
      </div>
      {!list.length ? (
        <p className="text-slate-400 text-sm">Ningún dispositivo con ese filtro.</p>
      ) : (
        <ul className="rounded-xl border border-white/8 divide-y divide-white/5 max-h-[560px] overflow-auto">
          {list.map((e) => {
            const p = e.perfil
            const isOpen = open === e.device
            return (
              <li key={e.device}>
                <button onClick={() => setOpen(isOpen ? null : e.device)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/5" aria-expanded={isOpen}>
                  <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center ${e.cuenta ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-slate-400'}`}>
                    {e.cuenta ? <UserRound className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-white truncate">
                      {e.cuenta || 'Sin cuenta'} · {APP[e.app] ?? e.app} {e.version}
                    </span>
                    <span className="block text-xs text-slate-400 truncate">
                      {flag(p?.pais ?? '')} {[p?.modelo, p?.sistema, p?.zona?.split('/').pop()?.replace(/_/g, ' ')].filter(Boolean).join(' · ') || 'Sin datos del equipo aún'}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-[11px] text-slate-400 leading-tight">
                    {fmt(e.ultimaVez)}
                    <span className="block">
                      {e.dias30} días · {e.canciones30} canc.
                    </span>
                  </span>
                  <ChevronDown className={`w-4 h-4 shrink-0 text-slate-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen && (
                  <div className="px-3 pb-4 pt-1 grid gap-4 sm:grid-cols-3 text-xs">
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 content-start">
                      {(
                        [
                          ['Cuenta', e.cuenta || 'Sin cuenta'],
                          ['App', `${APP[e.app] ?? e.app} ${e.version}`],
                          ['Modelo', p?.modelo],
                          ['Sistema', p?.sistema],
                          ['Navegador', p?.navegador],
                          ['Pantalla', p?.pantalla],
                          ['Memoria', p?.memoria],
                          ['Idioma', p?.idioma],
                          ['País', p?.pais ? `${flag(p.pais)} ${p.pais}` : ''],
                          ['Zona horaria', p?.zona],
                          ['Red', p?.red],
                          ['Tema', p?.tema],
                          ['Primera vez', fmt(e.primeraVez)],
                          ['Última vez', fmt(e.ultimaVez)],
                          ['Días de uso', `${e.dias} (${e.dias30} en 30 días)`],
                          ['Conexiones', `${e.conexiones30} en 30 días`],
                          ['Id', e.device],
                        ] as [string, string | undefined][]
                      ).map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt className="text-slate-500">{k}</dt>
                          <dd className="text-slate-200 break-all">{v || '—'}</dd>
                        </div>
                      ))}
                    </dl>
                    <div>
                      <p className="text-slate-400 font-semibold mb-1.5 flex items-center gap-1.5">
                        <Music2 className="w-3.5 h-3.5" /> Últimas canciones
                      </p>
                      {e.ultimasCanciones?.length ? (
                        <ul className="space-y-1">
                          {e.ultimasCanciones.map((c, i) => (
                            <li key={i} className="text-slate-200 truncate">
                              {c}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-slate-500">Ninguna</p>
                      )}
                    </div>
                    <div>
                      <p className="text-slate-400 font-semibold mb-1.5 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5" /> Qué vio (30 días)
                      </p>
                      {e.paginas?.length ? (
                        <ul className="space-y-1">
                          {e.paginas.map((pg) => (
                            <li key={pg.pagina} className="text-slate-200 truncate" title={pg.pagina}>
                              <span className="text-slate-500">{kind(pg.pagina)}:</span> {pg.titulo || pg.pagina}
                              {pg.veces > 1 && <span className="text-slate-500"> ×{pg.veces}</span>}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-slate-500">Sin páginas anotadas aún</p>
                      )}
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
