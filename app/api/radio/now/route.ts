import { NextRequest, NextResponse } from 'next/server'
import net from 'node:net'
import tls from 'node:tls'
import { splitRadioTitle } from '@/lib/radio-title'

// /api/radio/now?u=<emisora> → { raw, artist, song, art }
// La canción que suena en una radio por internet: el título que la emisora manda dentro de su
// transmisión (metadatos ICY «StreamTitle», los de Shoutcast e Icecast) y la carátula del disco
// (iTunes). En la app de Android esto lo hace el propio teléfono; aquí es para la web.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const cache = new Map<string, { at: number; data: NowData }>()
const artCache = new Map<string, string>()
type NowData = { raw: string; artist: string; song: string; art: string }

function privateHost(h: string) {
  // (pruebas locales)
  if (process.env.RADIO_NOW_ALLOW_LOCAL === '1') return false
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$|\[?f[cd])/i.test(h) || !h.includes('.')
}

/** Lee solo hasta el primer bloque de metadatos (unos KB) y corta */
function readIcyTitle(url: string, hops = 0): Promise<string | null> {
  return new Promise((resolve) => {
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return resolve(null)
    }
    if (!/^https?:$/.test(u.protocol) || privateHost(u.hostname)) return resolve(null)
    const secure = u.protocol === 'https:'
    const port = Number(u.port) || (secure ? 443 : 80)
    const opts = { host: u.hostname, port, servername: u.hostname }
    const sock: net.Socket = secure ? tls.connect(opts) : net.connect(opts)
    let done = false
    const finish = (v: string | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      sock.destroy()
      resolve(v)
    }
    const timer = setTimeout(() => finish(null), 7000)
    let buf = Buffer.alloc(0)
    let headerEnd = -1
    let metaint = 0
    sock.on(secure ? 'secureConnect' : 'connect', () => {
      sock.write(
        `GET ${u.pathname || '/'}${u.search} HTTP/1.0\r\nHost: ${u.host}\r\nIcy-MetaData: 1\r\nUser-Agent: Mozilla/5.0 (compatible; PulsoMusic)\r\nAccept: */*\r\nConnection: close\r\n\r\n`
      )
    })
    sock.on('error', () => finish(null))
    sock.on('end', () => finish(null))
    sock.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk])
      if (headerEnd < 0) {
        headerEnd = buf.indexOf('\r\n\r\n')
        if (headerEnd < 0) {
          if (buf.length > 16384) finish(null)
          return
        }
        const head = buf.subarray(0, headerEnd).toString('latin1')
        const status = Number(head.match(/^\S+\s+(\d{3})/)?.[1] || 0)
        if (status >= 300 && status < 400) {
          const loc = head.match(/\r\nlocation:\s*(.+)/i)?.[1]?.trim()
          if (!loc || hops >= 3) return finish(null)
          const next = new URL(loc, url).toString()
          done = true
          clearTimeout(timer)
          sock.destroy()
          return void readIcyTitle(next, hops + 1).then(resolve)
        }
        if (status !== 200) return finish(null)
        metaint = Number(head.match(/\r\nicy-metaint:\s*(\d+)/i)?.[1] || 0)
        if (!metaint || metaint > 256 * 1024) return finish(null)
        buf = buf.subarray(headerEnd + 4)
      }
      if (buf.length <= metaint) return
      const len = buf[metaint] * 16
      if (len === 0) return finish('')
      if (buf.length < metaint + 1 + len) return
      const meta = buf.subarray(metaint + 1, metaint + 1 + len)
      const end = meta.indexOf(0)
      const bytes = end >= 0 ? meta.subarray(0, end) : meta
      let text = bytes.toString('utf8')
      if (text.includes('�')) text = bytes.toString('latin1')
      finish(text.match(/StreamTitle='([\s\S]*?)';/)?.[1]?.trim() ?? '')
    })
  })
}

async function artFor(artist: string, song: string): Promise<string> {
  const key = `${artist}|${song}`.toLowerCase()
  const hit = artCache.get(key)
  if (hit !== undefined) return hit
  let art = ''
  try {
    const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(`${artist} ${song}`)}&entity=song&limit=5`, {
      signal: AbortSignal.timeout(4000),
    })
    if (r.ok) {
      const d = (await r.json()) as { results?: { artistName?: string; artworkUrl100?: string }[] }
      const want = artist.toLowerCase().split(/[\s,.&()\-/]+/).filter((w) => w.length > 2)
      const m = (d.results ?? []).find((x) => !want.length || want.some((w) => (x.artistName || '').toLowerCase().includes(w)))
      art = m?.artworkUrl100?.replace('100x100bb', '600x600bb') ?? ''
    }
  } catch {}
  if (artCache.size > 500) artCache.clear()
  artCache.set(key, art)
  return art
}

export async function GET(request: NextRequest) {
  const u = request.nextUrl.searchParams.get('u')?.trim() || ''
  const station = request.nextUrl.searchParams.get('s')?.slice(0, 120) || ''
  if (!/^https?:\/\//.test(u) || u.length > 600) return NextResponse.json({ error: 'u' }, { status: 400 })
  const now = Date.now()
  const hit = cache.get(u)
  let data: NowData
  if (hit && now - hit.at < 12000) data = hit.data
  else {
    const raw = (await readIcyTitle(u)) ?? ''
    const { artist, song } = splitRadioTitle(raw, station)
    const art = artist && song ? await artFor(artist, song) : ''
    data = { raw, artist, song, art }
    if (cache.size > 300) cache.clear()
    cache.set(u, { at: now, data })
  }
  return NextResponse.json(data, { headers: { 'Cache-Control': 'public, max-age=10, s-maxage=10' } })
}
