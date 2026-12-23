import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_URL } from '@/lib/supabase-public'
import { fixFor } from '@/lib/admin-fixes'

// /api/admin → datos del panel de administración (/admin). Solo para el correo administrador
// (variable ADMIN_EMAILS en Vercel; si no está, la cuenta principal). Lee con la service_role key.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const ADMINS = (process.env.ADMIN_EMAILS || 'carlospn.interactive@gmail.com')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean)
const SB_URL = process.env.SUPABASE_URL || SUPABASE_URL
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

let client: SupabaseClient | null = null
const db = () => (SB_KEY ? (client ??= createClient(SB_URL, SB_KEY, { auth: { persistSession: false } })) : null)
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })

async function adminEmail(d: SupabaseClient, token: string | undefined): Promise<string | null> {
  if (!token) return null
  const h = createHash('sha256').update(token).digest('hex')
  const { data } = await d.from('cuenta_sesiones').select('email').eq('token_hash', h).maybeSingle()
  const email = String(data?.email ?? '').toLowerCase()
  return email && ADMINS.includes(email) ? email : null
}

type Err = { mensaje: string; veces: number; dispositivos: number; primera?: string; ultima: string; casos?: unknown[] | null; donde: string[] | null; paginas: string[] | null; versiones: string[] | null; sinInternet: number }
type Resumen = { errores: Err[]; resueltos: { mensaje: string; nota: string; at: string }[] } & Record<string, unknown>

async function summary(d: SupabaseClient) {
  const { data, error } = await d.rpc('uso_admin_resumen')
  if (error) {
    if (/does not exist|schema cache|function/i.test(error.message)) return { ok: true, faltaSql: true }
    throw error
  }
  const r = data as Resumen
  const solved = new Map((r.resueltos ?? []).map((x) => [x.mensaje, x]))
  const errores = (r.errores ?? [])
    .map((g) => {
      const s = solved.get(g.mensaje)
      const ultima = String(g.ultima)
      return {
        ...g,
        donde: g.donde ?? [],
        paginas: g.paginas ?? [],
        versiones: g.versiones ?? [],
        ...fixFor(g.mensaje, g.donde?.[0] ?? ''),
        // Marcado como resuelto, salvo que haya vuelto a pasar después
        resuelto: s && Date.parse(s.at) > Date.parse(ultima) ? s.nota || 'Resuelto' : null,
        notaAnterior: s && Date.parse(s.at) <= Date.parse(ultima) ? s.nota : null,
      }
    })
    .sort((a, b) => Number(!!a.resuelto) - Number(!!b.resuelto) || b.dispositivos - a.dispositivos || b.veces - a.veces)
  // Versiones: cuál es la más nueva de cada app (las demás están desactualizadas)
  type V = { app: string; version: string; dispositivos: number; ultimaVez: string }
  const num = (v: string) => v.split('.').map((x) => parseInt(x, 10) || 0)
  const newer = (a: string, b: string) => {
    const x = num(a), y = num(b)
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
    return false
  }
  const latest: Record<string, string> = {}
  for (const v of (r.versiones as V[] | undefined) ?? []) if (!latest[v.app] || newer(v.version, latest[v.app])) latest[v.app] = v.version
  const versiones = ((r.versiones as V[] | undefined) ?? []).map((v) => ({ ...v, ultima: v.version === latest[v.app] }))
  // Detalle de cada dispositivo (SQL v5; si aún no se ejecutó, sin detalle)
  const det = await d.rpc('uso_admin_dispositivos').then(
    (x) => (x.error ? null : (x.data as unknown[])),
    () => null
  )
  const { resueltos: _r, ...rest } = r
  void _r
  // (Sin «diario» es el SQL de la primera versión: hay que volver a ejecutarlo)
  return { ok: true, faltaSql: false, sqlViejo: !('conexiones' in r), sqlV5: !!det, equipos: det ?? [], ...rest, versiones, errores }
}

// ===== Errores uno por uno, por fecha (sección «Errores» del panel) =====
/** Qué error es (sin los números que cambian en cada caso): así se agrupan los iguales */
function errorKind(donde: string, mensaje: string): string {
  if (donde === 'corte-al-volver') return 'corte-al-volver'
  return mensaje.replace(/\d+([.,]\d+)?/g, '#').replace(/\s+/g, ' ').trim().slice(0, 160)
}

async function errorList(d: SupabaseClient, desde: string, hasta: string) {
  const from = Date.parse(desde)
  const to = Date.parse(hasta)
  if (!from || !to || to <= from) return { ok: false, error: 'Fechas no válidas' }
  const [rows, solved] = await Promise.all([
    d
      .from('uso_errores')
      .select('id, at, app, version, cuenta, device, pagina, online, donde, mensaje')
      .gte('at', new Date(from).toISOString())
      .lt('at', new Date(to).toISOString())
      .order('at', { ascending: false })
      .limit(1500),
    d.from('uso_errores_resueltos').select('mensaje, nota, at'),
  ])
  if (rows.error) throw rows.error
  const res = new Map((solved.data ?? []).map((x) => [String(x.mensaje), x]))
  type Row = { id: number; at: string; app: string; version: string; cuenta: string | null; device: string; pagina: string; online: boolean; donde: string; mensaje: string }
  const list = ((rows.data ?? []) as Row[]).map((r) => {
    const tipo = errorKind(r.donde, r.mensaje)
    const s = res.get(tipo) ?? res.get(r.mensaje)
    return {
      id: r.id,
      at: r.at,
      app: r.app,
      version: r.version,
      cuenta: r.cuenta ?? '',
      device: r.device.slice(0, 8),
      pagina: r.pagina,
      online: r.online,
      donde: r.donde,
      mensaje: r.mensaje,
      tipo,
      ...fixFor(r.mensaje, r.donde),
      // Resuelto: marcado después de que pasó este caso
      resuelto: s && Date.parse(String(s.at)) > Date.parse(r.at) ? String(s.nota || 'Resuelto') : null,
    }
  })
  return { ok: true, errores: list, tope: list.length >= 1500 }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { token?: string; action?: string; mensaje?: string; nota?: string; desde?: string; hasta?: string } | null
  const d = db()
  if (!d) return json({ ok: false, error: 'Falta la variable SUPABASE_SERVICE_ROLE_KEY en Vercel' }, 500)
  const email = await adminEmail(d, body?.token).catch(() => null)
  if (!email) return json({ ok: false, error: 'admin' }, 403)
  try {
    if (body?.action === 'resolver' && body.mensaje) {
      const { error } = await d.from('uso_errores_resueltos').upsert({ mensaje: body.mensaje, nota: String(body.nota ?? '').slice(0, 500), at: new Date().toISOString() })
      if (error) throw error
      return json({ ok: true })
    }
    if (body?.action === 'reabrir' && body.mensaje) {
      const { error } = await d.from('uso_errores_resueltos').delete().eq('mensaje', body.mensaje)
      if (error) throw error
      return json({ ok: true })
    }
    if (body?.action === 'errores') return json(await errorList(d, String(body.desde ?? ''), String(body.hasta ?? '')))
    return json(await summary(d))
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500)
  }
}
