// Catálogo de álbumes y artistas (como en Spotify).
// - Datos (portadas, discografía, lista de canciones): API pública de Deezer, sin clave.
// - Sonido completo: YouTube. Se busca el álbum oficial de YouTube Music (todas las
//   canciones en orden) vía Piped y, si no está, cada canción por separado. Sin cuota.
import { getInstances, fetchJson } from '@/lib/audio-sources'
import { publicSearch, formatSeconds } from '@/lib/public-search'
import { bestTrack } from '@/lib/track-match'
import type { MusicVideo } from '@/lib/youtube-music'

// Se puede cambiar con DEEZER_API_BASE (p. ej. para pruebas)
const DEEZER = process.env.DEEZER_API_BASE || 'https://api.deezer.com'

export interface CatalogArtist {
  id: number
  name: string
  picture: string
  albums?: number
  fans?: number
}

export interface CatalogAlbum {
  id: number
  title: string
  cover: string
  artist: { id: number; name: string }
  year?: string
  type?: string // album | single | ep | compile
  tracks?: number
}

export interface CatalogTrack {
  id: number
  title: string
  duration: number // segundos
  position: number
  artist: string
}

export interface CatalogAlbumDetail extends CatalogAlbum {
  genres: string[]
  duration: number
  label?: string
  releaseDate?: string // AAAA-MM-DD
  fans?: number
  artistPicture?: string
  trackList: CatalogTrack[]
}

async function deezer<T>(path: string, revalidate = 86400): Promise<T> {
  const res = await fetch(`${DEEZER}${path}`, { next: { revalidate } })
  if (!res.ok) throw new Error(`Deezer ${res.status}`)
  const data = (await res.json()) as T & { error?: { message?: string } }
  // Deezer responde 200 con { error } cuando algo falla
  if (data && typeof data === 'object' && 'error' in data && data.error) throw new Error(data.error.message || 'Deezer error')
  return data
}

interface DzArtist {
  id: number
  name: string
  picture_xl?: string
  picture_big?: string
  picture_medium?: string
  nb_album?: number
  nb_fan?: number
}
interface DzAlbum {
  id: number
  title: string
  cover_xl?: string
  cover_big?: string
  cover_medium?: string
  release_date?: string
  record_type?: string
  nb_tracks?: number
  artist?: { id: number; name: string }
}

const mapArtist = (a: DzArtist): CatalogArtist => ({
  id: a.id,
  name: a.name,
  picture: a.picture_big || a.picture_xl || a.picture_medium || '',
  albums: a.nb_album,
  fans: a.nb_fan,
})

const mapAlbum = (a: DzAlbum, artist?: { id: number; name: string }): CatalogAlbum => ({
  id: a.id,
  title: a.title,
  cover: a.cover_big || a.cover_xl || a.cover_medium || '',
  artist: a.artist ?? artist ?? { id: 0, name: '' },
  year: a.release_date?.slice(0, 4),
  type: a.record_type,
  tracks: a.nb_tracks,
})

const normName2 = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** ¿Lo buscado es este artista? (igual o casi igual al nombre) */
function isArtistQuery(q: string, name: string) {
  const a = normName2(name)
  const n = normName2(q)
  return !!a && !!n && (a === n || (n.startsWith(a) && a.length >= n.length * 0.6) || (a.startsWith(n) && n.length >= a.length * 0.6))
}

/**
 * Discografía completa de un artista: Deezer la entrega de a páginas (antes se pedía solo la
 * primera y faltaban discos). Sin repetidos (versión explícita y limpia, reediciones con el mismo
 * nombre: queda la más completa) y de la más nueva a la más antigua.
 */
export async function artistAlbums(id: number | string, artist?: { id: number; name: string }): Promise<CatalogAlbum[]> {
  const all: DzAlbum[] = []
  for (let index = 0; index < 500; index += 100) {
    const page = await deezer<{ data: DzAlbum[]; total?: number; next?: string }>(`/artist/${id}/albums?limit=100&index=${index}`).catch(() => null)
    if (!page?.data?.length) break
    all.push(...page.data)
    if (!page.next || (page.total && all.length >= page.total)) break
  }
  const best = new Map<string, DzAlbum>()
  for (const a of all) {
    const key = `${a.record_type || 'album'}|${normName2(a.title.replace(/\((explicit|clean|edited)[^)]*\)/gi, ''))}`
    const cur = best.get(key)
    if (!cur || (a.nb_tracks || 0) > (cur.nb_tracks || 0) || ((a.nb_tracks || 0) === (cur.nb_tracks || 0) && (a.release_date || '') < (cur.release_date || ''))) best.set(key, a)
  }
  return Array.from(best.values())
    .sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''))
    .map((a) => mapAlbum(a, artist))
}

export async function searchCatalog(q: string) {
  const query = encodeURIComponent(q)
  const [artists, albums] = await Promise.all([
    deezer<{ data: DzArtist[] }>(`/search/artist?q=${query}&limit=8`, 3600).then((d) => d.data.map(mapArtist)).catch(() => []),
    deezer<{ data: DzAlbum[] }>(`/search/album?q=${query}&limit=12`, 3600).then((d) => d.data.map((a) => mapAlbum(a))).catch(() => []),
  ])
  // Se buscó un artista: su discografía completa (antes solo salían discos con nombre parecido,
  // a veces de otros artistas, y faltaban los suyos)
  const top = artists[0]
  if (top && isArtistQuery(q, top.name)) {
    const disco = await artistAlbums(top.id, { id: top.id, name: top.name }).catch(() => [])
    if (disco.length) return { artists, albums, discography: { artist: { id: top.id, name: top.name }, albums: disco } }
  }
  return { artists, albums }
}

export async function getArtist(id: string) {
  const artist = await deezer<DzArtist>(`/artist/${id}`).then(mapArtist)
  const albums = await artistAlbums(id, { id: artist.id, name: artist.name })
  return { artist, albums }
}

export async function getAlbum(id: string): Promise<CatalogAlbumDetail> {
  const album = await deezer<
    DzAlbum & {
      duration?: number
      label?: string
      fans?: number
      genres?: { data?: { name: string }[] }
      artist?: { id: number; name: string; picture_xl?: string; picture_big?: string; picture_medium?: string }
    }
  >(`/album/${id}`)
  const tracks = await deezer<{
    data: { id: number; title: string; duration: number; track_position?: number; artist?: { name: string } }[]
  }>(`/album/${id}/tracks?limit=200`)
  return {
    ...mapAlbum(album),
    genres: album.genres?.data?.map((g) => g.name) ?? [],
    duration: album.duration ?? tracks.data.reduce((sum, t) => sum + (t.duration || 0), 0),
    label: album.label,
    releaseDate: album.release_date,
    fans: album.fans,
    artistPicture: album.artist?.picture_big || album.artist?.picture_xl || album.artist?.picture_medium,
    trackList: tracks.data.map((t, i) => ({
      id: t.id,
      title: t.title,
      duration: t.duration,
      position: t.track_position ?? i + 1,
      artist: t.artist?.name || album.artist?.name || '',
    })),
  }
}

// ===== Del catálogo a canciones reproducibles (videos de YouTube) =====

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

interface PipedSearchItem {
  url?: string
  name?: string
  uploaderName?: string
  type?: string
}
interface PipedPlaylist {
  relatedStreams?: { url?: string; title?: string; duration?: number; uploaderName?: string }[]
}

/** Busca el álbum oficial de YouTube Music y devuelve sus videos en orden. */
async function findYouTubeMusicAlbum(artist: string, title: string): Promise<{ id: string; title: string; duration?: number }[]> {
  const { piped } = await getInstances()
  const q = encodeURIComponent(`${artist} ${title}`)
  const wanted = normalize(title)
  return Promise.any(
    piped.slice(0, 5).map(async (base) => {
      const found = await fetchJson<{ items?: PipedSearchItem[] }>(`${base}/search?q=${q}&filter=music_albums`, 8000)
      const match = (found.items ?? []).find((i) => {
        const name = normalize(i.name || '')
        return i.url?.includes('list=') && name && (name.includes(wanted) || wanted.includes(name))
      })
      if (!match?.url) throw new Error('sin álbum')
      const listId = new URLSearchParams(match.url.split('?')[1]).get('list')
      const playlist = await fetchJson<PipedPlaylist>(`${base}/playlists/${listId}`, 8000)
      const videos = (playlist.relatedStreams ?? [])
        .map((s) => ({ id: new URLSearchParams((s.url || '').split('?')[1]).get('v') || '', title: s.title || '', duration: s.duration }))
        .filter((v) => /^[A-Za-z0-9_-]{11}$/.test(v.id))
      if (videos.length === 0) throw new Error('vacío')
      return videos
    })
  ).catch(() => [])
}

/** Busca una canción suelta, preferentemente con una duración parecida. */
async function findTrack(artist: string, title: string, duration: number): Promise<string | null> {
  const results = await publicSearch(`${artist} - ${title} audio`).catch(() => [])
  // Solo si es esa canción de ese artista (nunca otra canción "parecida")
  const best = bestTrack(
    results.map((r) => ({ id: r.id, title: r.title, channel: r.author, seconds: r.lengthSeconds })),
    artist,
    title,
    duration
  )
  return best?.id ?? null
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i])
      }
    })
  )
  return out
}

const playableCache = new Map<string, { at: number; tracks: MusicVideo[] }>()

/** Canciones del álbum listas para el reproductor (con el ID de YouTube de cada una). */
export async function getPlayableAlbum(id: string): Promise<MusicVideo[]> {
  const hit = playableCache.get(id)
  if (hit && Date.now() - hit.at < 24 * 60 * 60 * 1000) return hit.tracks

  const album = await getAlbum(id)
  const artist = album.artist.name
  const toVideo = (ytId: string, t: CatalogTrack): MusicVideo => ({
    id: ytId,
    title: `${t.artist || artist} - ${t.title}`,
    channelTitle: t.artist || artist,
    thumbnail: album.cover,
    publishedAt: album.year || '',
    description: album.title,
    duration: formatSeconds(t.duration),
    album: album.title,
  })

  let tracks: MusicVideo[] = []
  const ytAlbum = await findYouTubeMusicAlbum(artist, album.title)
  if (ytAlbum.length >= Math.max(1, Math.floor(album.trackList.length * 0.6))) {
    // Mismo orden que el álbum: se usan los títulos y duraciones de Deezer cuando coinciden en cantidad
    tracks = ytAlbum.map((v, i) => {
      const t = album.trackList[i]
      return t && ytAlbum.length === album.trackList.length
        ? toVideo(v.id, t)
        : { ...toVideo(v.id, { id: i, title: v.title, duration: v.duration || 0, position: i + 1, artist }), title: `${artist} - ${v.title}` }
    })
  } else {
    const ids = await mapLimit(album.trackList, 4, (t) => findTrack(t.artist || artist, t.title, t.duration))
    tracks = album.trackList.flatMap((t, i) => (ids[i] ? [toVideo(ids[i] as string, t)] : []))
  }

  if (tracks.length > 0) {
    playableCache.set(id, { at: Date.now(), tracks })
    if (playableCache.size > 200) playableCache.delete(playableCache.keys().next().value as string)
  }
  return tracks
}

/** Últimos lanzamientos de varios artistas (para "Novedades de los artistas que sigues"). */
export async function getLatestReleases(ids: number[], perArtist = 3): Promise<CatalogAlbum[]> {
  const lists = await Promise.all(
    ids.slice(0, 40).map((id) =>
      deezer<{ data: DzAlbum[] }>(`/artist/${id}/albums?limit=25`, 21600)
        .then((d) =>
          d.data
            .map((a) => mapAlbum(a, a.artist ?? { id, name: '' }))
            .sort((a, b) => (b.year || '').localeCompare(a.year || '') || b.id - a.id)
            .slice(0, perArtist)
            .map((a) => ({ ...a, artist: a.artist.name ? a.artist : { id, name: '' } }))
        )
        .catch(() => [] as CatalogAlbum[])
    )
  )
  return lists.flat().sort((a, b) => (b.year || '').localeCompare(a.year || '') || b.id - a.id)
}

/** Canciones del álbum para sonar al instante: con su video si ya se conoce, si no "pendientes". */
export async function getQuickAlbum(id: string): Promise<MusicVideo[]> {
  const hit = playableCache.get(id)
  if (hit && Date.now() - hit.at < 24 * 60 * 60 * 1000) return hit.tracks
  const album = await getAlbum(id)
  const artist = album.artist.name
  return album.trackList.map((t) => ({
    id: `dz-${t.id}`,
    title: `${t.artist || artist} - ${t.title}`,
    channelTitle: t.artist || artist,
    thumbnail: album.cover,
    publishedAt: album.year || '',
    description: album.title,
    duration: formatSeconds(t.duration),
    album: album.title,
    pending: { artist: t.artist || artist, title: t.title, duration: t.duration },
    artistId: album.artist.id || undefined,
  }))
}

/**
 * Canciones más escuchadas de un artista (por ID o por nombre exacto), listas para la cola como
 * "pendientes". Sirve para seguir con el mismo artista o grupo cuando termina lo que sonaba.
 */
export async function getArtistTopTracks(opts: { id?: number; name?: string }, limit = 40): Promise<MusicVideo[]> {
  let id = opts.id
  if (!id && opts.name) {
    const found = await deezer<{ data: DzArtist[] }>(`/search/artist?q=${encodeURIComponent(opts.name)}&limit=5`, 86400).catch(() => ({ data: [] }))
    const want = normalize(opts.name)
    id = found.data.find((a) => normalize(a.name) === want)?.id
  }
  if (!id) return []
  const top = await deezer<{
    data: { id: number; title: string; duration: number; artist?: { id: number; name: string }; album?: { title?: string; cover_xl?: string; cover_big?: string } }[]
  }>(`/artist/${id}/top?limit=${limit}`, 21600)
  return top.data.map((t) => {
    const artist = t.artist?.name || opts.name || ''
    return {
      id: `dz-${t.id}`,
      title: `${artist} - ${t.title}`,
      channelTitle: artist,
      thumbnail: t.album?.cover_big || t.album?.cover_xl || '',
      publishedAt: '',
      description: t.album?.title || '',
      duration: formatSeconds(t.duration),
      album: t.album?.title,
      pending: { artist, title: t.title, duration: t.duration },
      artistId: id,
    }
  })
}

/** Artistas parecidos (los "relacionados" de Deezer), por ID o por nombre */
export async function getRelatedArtists(opts: { id?: number; name?: string }, limit = 12): Promise<CatalogArtist[]> {
  let id = opts.id
  if (!id && opts.name) {
    const found = await deezer<{ data: DzArtist[] }>(`/search/artist?q=${encodeURIComponent(opts.name)}&limit=5`, 86400).catch(() => ({ data: [] }))
    const want = normalize(opts.name)
    id = (found.data.find((a) => normalize(a.name) === want) ?? found.data[0])?.id
  }
  if (!id) return []
  const related = await deezer<{ data: DzArtist[] }>(`/artist/${id}/related?limit=${limit}`, 86400).catch(() => ({ data: [] }))
  return related.data.slice(0, limit).map(mapArtist)
}

/**
 * Para seguir cuando termina lo que sonaba: canciones de artistas parecidos (los "relacionados" de
 * Deezer) mezcladas con unas pocas del mismo artista. Todas "pendientes" (se buscan al sonar).
 */
export async function getSimilarTracks(opts: { id?: number; name?: string }, skip: string[] = []): Promise<MusicVideo[]> {
  let id = opts.id
  if (!id && opts.name) {
    const found = await deezer<{ data: DzArtist[] }>(`/search/artist?q=${encodeURIComponent(opts.name)}&limit=5`, 86400).catch(() => ({ data: [] }))
    const want = normalize(opts.name)
    id = (found.data.find((a) => normalize(a.name) === want) ?? found.data[0])?.id
  }
  if (!id) return []
  const related = await deezer<{ data: DzArtist[] }>(`/artist/${id}/related?limit=20`, 86400).catch(() => ({ data: [] }))
  // Unos cuantos distintos cada vez (no siempre los mismos primeros)
  const pool = related.data.slice(0, 20)
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const pick = <T,>(a: T[], n: number) => [...a].sort(() => Math.random() - 0.5).slice(0, n)
  const lists = await Promise.all([
    getArtistTopTracks({ id }, 15).then((t) => pick(t, 3)).catch(() => []),
    ...pool.slice(0, 7).map((a) => getArtistTopTracks({ id: a.id, name: a.name }, 10).then((t) => pick(t, 3)).catch(() => [] as MusicVideo[])),
  ])
  const seen = new Set(skip.map(normalize))
  // Intercaladas: un artista distinto en cada canción
  const out: MusicVideo[] = []
  for (let round = 0; round < 3; round++)
    for (const l of lists) {
      const t = l[round]
      const key = t && normalize(t.title)
      if (t && !seen.has(key)) {
        seen.add(key)
        out.push(t)
      }
    }
  return out
}

const resolveCache = new Map<string, { at: number; id: string }>()

/** Video de YouTube de una canción (sin cuota primero; si tarda, con la API oficial). */
export async function resolveTrack(artist: string, title: string, duration: number): Promise<string | null> {
  const key = `${artist}|${title}`.toLowerCase()
  const hit = resolveCache.get(key)
  if (hit && Date.now() - hit.at < 7 * 24 * 60 * 60 * 1000) return hit.id

  const pick = (list: { id: string; title: string; channel: string; seconds?: number }[]) =>
    bestTrack(list, artist, title, duration)?.id ?? null
  const viaPublic = findTrack(artist, title, duration)
  // Si la búsqueda gratuita no responde en 4 s, se usa la oficial (rápida, con cuota diaria)
  const viaApi = new Promise<string | null>((resolve) => setTimeout(resolve, 4000, null)).then(async () => {
    const { searchMusicVideos } = await import('@/lib/youtube-music')
    const r = await searchMusicVideos(`${artist} ${title}`, undefined, 8).catch(() => ({ videos: [] as MusicVideo[] }))
    return pick(r.videos.map((v) => ({ id: v.id, title: v.title, channel: v.channelTitle, seconds: secondsOf(v.duration) })))
  })
  const id = await Promise.any([viaPublic.then((v) => v ?? Promise.reject()), viaApi.then((v) => v ?? Promise.reject())]).catch(() => null)
  if (id) {
    resolveCache.set(key, { at: Date.now(), id })
    if (resolveCache.size > 2000) resolveCache.delete(resolveCache.keys().next().value as string)
  }
  return id
}

function secondsOf(d?: string): number {
  if (!d) return 0
  const iso = d.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/)
  if (iso) return Number(iso[1] || 0) * 3600 + Number(iso[2] || 0) * 60 + Number(iso[3] || 0)
  return d.split(':').reduce((acc, part) => acc * 60 + (Number(part) || 0), 0)
}

const normName = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*(-\s*topic|vevo|official|oficial)\s*$/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Álbum y artista del catálogo para una canción (para "Ir al álbum" / "Ir al artista") */
export async function findTrackInfo(artist: string, title: string) {
  const cleanTitle = title
    .replace(/^\d{1,3}[\s.\-_)]+/, '')
    .replace(/\s*[([](official|oficial|video|audio|lyric|letra|visualizer|hd|4k|remaster)[^)\]]*[)\]]/gi, '')
    .trim()
  const wanted = normName(artist)
  type Hit = { title: string; artist: DzArtist; album: DzAlbum }
  const search = (q: string) =>
    deezer<{ data: Hit[] }>(`/search/track?q=${encodeURIComponent(q)}&limit=10`, 3600)
      .then((d) => d.data ?? [])
      .catch(() => [] as Hit[])
  // Búsqueda exacta; si no encuentra nada, una simple (artista + canción)
  let list = await search(`artist:"${artist}" track:"${cleanTitle}"`)
  if (!list.length) list = await search(`${artist} ${cleanTitle}`)
  const hit = list.find((t) => normName(t.artist.name) === wanted) ?? list[0]
  if (hit)
    return {
      album: { id: hit.album.id, title: hit.album.title, cover: hit.album.cover_big || hit.album.cover_medium || '' },
      artist: { id: hit.artist.id, name: hit.artist.name },
    }
  // Sin la canción: al menos el artista (para «Ir al artista» y su discografía)
  const found = await deezer<{ data: DzArtist[] }>(`/search/artist?q=${encodeURIComponent(artist)}&limit=5`, 86400).catch(() => ({ data: [] as DzArtist[] }))
  const a = found.data.find((x) => normName(x.name) === wanted) ?? found.data[0]
  return a ? { album: null, artist: { id: a.id, name: a.name } } : null
}

/**
 * ¿Es una canción de verdad? (Historia del artista: lo «entre comillas» puede ser un programa,
 * una lista, un festival…). Sí, si Deezer tiene una canción con ese título del artista de la
 * página o de un artista nombrado en el mismo párrafo. null = no se pudo comprobar.
 */
export async function isRealSong(title: string, artist: string, context: string): Promise<boolean | null> {
  const clean = (s: string) => normName(s.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, ''))
  const want = clean(title)
  if (!want) return false
  const ctx = ` ${normName(context)} `
  const me = normName(artist)
  type Hit = { title: string; title_short?: string; artist: DzArtist }
  let list: Hit[]
  try {
    list = (await deezer<{ data: Hit[] }>(`/search/track?q=${encodeURIComponent(`track:"${title}"`)}&limit=50`, 7 * 86400)).data ?? []
  } catch {
    return null
  }
  return list.some((t) => {
    if (clean(t.title_short || t.title) !== want && clean(t.title) !== want) return false
    const a = normName(t.artist.name)
    return a === me || (a.length > 2 && ctx.includes(` ${a} `))
  })
}
