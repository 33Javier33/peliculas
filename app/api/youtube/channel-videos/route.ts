import { NextRequest, NextResponse } from 'next/server'
import { decodeEntities } from '@/lib/youtube-music'
import { publicSearch, isQuotaBlocked, noteYouTubeError } from '@/lib/public-search'

// Videos de un canal (al tocar el nombre del canal debajo de un video):
// /api/youtube/channel-videos?video=<id del video que se veía>&name=<nombre del canal>
// → { channel, items: { id, title, channel }[] } (lo más visto del canal primero)
const API = 'https://www.googleapis.com/youtube/v3'

type Item = { id: string; title: string; channel: string }

export async function GET(req: NextRequest) {
  const video = (req.nextUrl.searchParams.get('video') || '').trim()
  const name = (req.nextUrl.searchParams.get('name') || '').trim().slice(0, 100)
  if (!/^[A-Za-z0-9_-]{11}$/.test(video) && !name) return NextResponse.json({ items: [] }, { status: 400 })
  const key = process.env.YOUTUBE_API_KEY
  if (key && !isQuotaBlocked() && /^[A-Za-z0-9_-]{11}$/.test(video)) {
    try {
      // El canal del video y, con él, sus videos más vistos
      const d = await fetch(`${API}/videos?part=snippet&id=${video}&key=${key}`, { next: { revalidate: 86400 } }).then((r) => r.json())
      const channelId: string | undefined = d?.items?.[0]?.snippet?.channelId
      const channel = decodeEntities(d?.items?.[0]?.snippet?.channelTitle || name)
      if (channelId) {
        const u = new URL(`${API}/search`)
        u.searchParams.set('key', key)
        u.searchParams.set('part', 'snippet')
        u.searchParams.set('type', 'video')
        u.searchParams.set('channelId', channelId)
        u.searchParams.set('order', 'viewCount')
        u.searchParams.set('videoEmbeddable', 'true')
        u.searchParams.set('maxResults', '40')
        const r = await fetch(u.toString(), { next: { revalidate: 6 * 3600 } })
        if (!r.ok) {
          const body = await r.json().catch(() => ({}))
          noteYouTubeError(r.status, body?.error?.message || `YouTube ${r.status}`)
          throw new Error('youtube')
        }
        const s = (await r.json()) as { items?: { id: { videoId?: string }; snippet: { title: string; channelTitle: string } }[] }
        const items: Item[] = (s.items ?? [])
          .filter((i) => i.id?.videoId)
          .map((i) => ({ id: i.id.videoId as string, title: decodeEntities(i.snippet.title), channel: decodeEntities(i.snippet.channelTitle) }))
        if (items.length) return NextResponse.json({ channel, items }, { headers: { 'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=86400' } })
      }
    } catch {
      // cuota o error: respaldo
    }
  }
  // Respaldo: buscar el nombre del canal y quedarse con los de ese mismo canal
  if (!name) return NextResponse.json({ items: [] })
  const same = (a: string) => a.replace(/\s+/g, '').toLowerCase() === name.replace(/\s+/g, '').toLowerCase()
  const pages = await Promise.all([1, 2].map((p) => publicSearch(name, p).catch(() => [])))
  const seen = new Set<string>()
  const items: Item[] = pages
    .flat()
    .filter((v) => same(decodeEntities(v.author)) && !seen.has(v.id) && seen.add(v.id))
    .map((v) => ({ id: v.id, title: decodeEntities(v.title), channel: decodeEntities(v.author) }))
  return NextResponse.json({ channel: name, items }, { headers: { 'Cache-Control': items.length ? 'public, s-maxage=3600' : 'public, s-maxage=120' } })
}
