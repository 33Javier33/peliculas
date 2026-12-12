// Shorts (videos cortos verticales de YouTube) para la sección Shorts de PulsoMedia y PulsoMusic.
// Se buscan con la API oficial (videoDuration=short + #shorts) y, si no hay cuota, en las
// instancias públicas. Solo quedan los de hasta 3 minutos.
import { decodeEntities } from '@/lib/youtube-music'
import { publicSearch, isQuotaBlocked, noteYouTubeError } from '@/lib/public-search'

const API = 'https://www.googleapis.com/youtube/v3'
const MAX_SECONDS = 180

export interface Short {
  id: string
  title: string
  channel: string
  /** Id del canal (para ver sus Shorts); con el respaldo no viene y se busca por el nombre */
  channelId?: string
  thumbnail: string
  seconds: number
  views?: number
  likes?: number
  publishedAt?: string
}

export interface ShortsPage {
  items: Short[]
  next?: string
}

const isoSeconds = (iso?: string) => {
  const m = iso?.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/)
  return m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : 0
}

/**
 * Fuera lo que no es para un público hispano: títulos escritos en otros alfabetos (hindi, tamil,
 * bengalí, árabe, tailandés, chino, coreano, ruso…) o marcados como de India/Pakistán. Antes el
 * «lo más visto» con #shorts era casi todo de allá.
 */
const FOREIGN_SCRIPT = /[\u0400-\u04FF\u0590-\u06FF\u0750-\u077F\u0900-\u0DFF\u0E00-\u0EFF\u1000-\u109F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/g
const FOREIGN_WORDS = /\b(india|indian|hindi|bhai|bhojpuri|desi|tamil|telugu|kannada|malayalam|punjabi|bollywood|pakistan|pakistani|bangla|bangladesh|urdu|nepal|nepali|indonesia|bhaiya)\b/i
export function isForeignShort(title: string, channel = ''): boolean {
  const text = `${title} ${channel}`
  const foreign = (text.match(FOREIGN_SCRIPT) || []).length
  const letters = (text.match(/[A-Za-zÀ-ÿ]/g) || []).length + foreign || 1
  if (foreign / letters > 0.15) return true
  return FOREIGN_WORDS.test(text)
}

/**
 * q: tema o artista ('' = lo más visto de las últimas semanas). next: página siguiente.
 */
export async function getShorts(q: string, next?: string, region = 'CL'): Promise<ShortsPage> {
  const key = process.env.YOUTUBE_API_KEY
  const pub = next?.match(/^pub:(\d+)$/)
  if (key && !pub && !isQuotaBlocked()) {
    try {
      return await apiShorts(key, q, next, region)
    } catch {
      // cuota o error: respaldo
    }
  }
  const page = pub ? Number(pub[1]) : 1
  // (sin tema: en español, no «shorts» a secas, que trae de todo el mundo)
  const found = await publicSearch(`${q || 'shorts en español'} #shorts`, page).catch(() => [])
  return {
    items: found
      .filter((v) => (v.lengthSeconds ?? 0) > 0 && (v.lengthSeconds ?? 0) <= MAX_SECONDS && !isForeignShort(v.title, v.author))
      .map((v) => ({ id: v.id, title: decodeEntities(v.title), channel: decodeEntities(v.author), thumbnail: `https://i.ytimg.com/vi/${v.id}/oar2.jpg`, seconds: v.lengthSeconds ?? 0, views: v.views })),
    next: found.length ? `pub:${page + 1}` : undefined,
  }
}

/**
 * Los Shorts de un canal (al tocar el @ de un Short): con su id por la API oficial, lo más nuevo
 * primero; sin cuota, por el nombre en las instancias públicas (solo los de ese mismo canal).
 */
export async function getChannelShorts(channelId: string, name: string, next?: string): Promise<ShortsPage> {
  const key = process.env.YOUTUBE_API_KEY
  const pub = next?.match(/^pub:(\d+)$/)
  if (key && channelId && !pub && !isQuotaBlocked()) {
    try {
      return await apiShorts(key, '', next, '', channelId)
    } catch {
      // cuota o error: respaldo
    }
  }
  if (!name) return { items: [] }
  const page = pub ? Number(pub[1]) : 1
  const same = (a: string) => a.replace(/\s+/g, '').toLowerCase() === name.replace(/\s+/g, '').toLowerCase()
  const found = await publicSearch(`${name} #shorts`, page).catch(() => [])
  return {
    items: found
      .filter((v) => same(decodeEntities(v.author)) && (v.lengthSeconds ?? 0) > 0 && (v.lengthSeconds ?? 0) <= MAX_SECONDS)
      .map((v) => ({ id: v.id, title: decodeEntities(v.title), channel: decodeEntities(v.author), channelId: channelId || undefined, thumbnail: `https://i.ytimg.com/vi/${v.id}/oar2.jpg`, seconds: v.lengthSeconds ?? 0, views: v.views })),
    next: found.length && page < 4 ? `pub:${page + 1}` : undefined,
  }
}

async function apiShorts(key: string, q: string, next: string | undefined, region: string, channelId?: string): Promise<ShortsPage> {
  const u = new URL(`${API}/search`)
  u.searchParams.set('key', key)
  u.searchParams.set('part', 'snippet')
  u.searchParams.set('type', 'video')
  u.searchParams.set('videoDuration', 'short')
  u.searchParams.set('videoEmbeddable', 'true')
  u.searchParams.set('maxResults', '25')
  if (channelId) {
    // Un canal: todo lo corto que subió, lo más nuevo primero
    u.searchParams.set('channelId', channelId)
    u.searchParams.set('order', 'date')
  } else {
    u.searchParams.set('regionCode', region)
    u.searchParams.set('relevanceLanguage', 'es')
    u.searchParams.set('q', `${q || 'en español'} #shorts`.trim())
  }
  if (!q && !channelId) {
    // Sin tema: lo más visto de las últimas 3 semanas en español (antes era lo más visto del mundo
    // con #shorts: casi todo de India)
    u.searchParams.set('order', 'viewCount')
    u.searchParams.set('publishedAfter', new Date(Date.now() - 21 * 86400_000).toISOString().slice(0, 10) + 'T00:00:00Z')
  }
  if (next) u.searchParams.set('pageToken', next)
  const r = await fetch(u.toString(), { next: { revalidate: 6 * 3600 } })
  if (!r.ok) {
    const body = await r.json().catch(() => ({}))
    const msg = body?.error?.message || `YouTube ${r.status}`
    noteYouTubeError(r.status, msg)
    throw new Error(msg)
  }
  const d = (await r.json()) as { items?: { id: { videoId: string }; snippet: { title: string; channelTitle: string; channelId?: string; publishedAt: string } }[]; nextPageToken?: string }
  const items = (d.items ?? []).filter((i) => i.id?.videoId)
  if (!items.length) return { items: [], next: undefined }
  const v = new URL(`${API}/videos`)
  v.searchParams.set('key', key)
  v.searchParams.set('part', 'contentDetails,statistics')
  v.searchParams.set('id', items.map((i) => i.id.videoId).join(','))
  const det = await fetch(v.toString(), { next: { revalidate: 6 * 3600 } })
    .then((x) => (x.ok ? x.json() : { items: [] }))
    .catch(() => ({ items: [] })) as { items?: { id: string; contentDetails?: { duration?: string }; statistics?: { viewCount?: string; likeCount?: string } }[] }
  const info = new Map((det.items ?? []).map((x) => [x.id, x]))
  return {
    items: items
      .map((i) => {
        const x = info.get(i.id.videoId)
        return {
          id: i.id.videoId,
          title: decodeEntities(i.snippet.title),
          channel: decodeEntities(i.snippet.channelTitle),
          channelId: i.snippet.channelId,
          thumbnail: `https://i.ytimg.com/vi/${i.id.videoId}/oar2.jpg`,
          seconds: isoSeconds(x?.contentDetails?.duration),
          views: x?.statistics?.viewCount ? Number(x.statistics.viewCount) : undefined,
          likes: x?.statistics?.likeCount ? Number(x.statistics.likeCount) : undefined,
          publishedAt: i.snippet.publishedAt,
        }
      })
      .filter((s) => s.seconds > 0 && s.seconds <= MAX_SECONDS && (channelId ? true : !isForeignShort(s.title, s.channel))),
    next: d.nextPageToken,
  }
}
