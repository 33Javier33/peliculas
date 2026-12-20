import { create } from 'zustand'
import { useVideoStore } from '@/store/videoStore'
import { isMusicTrack } from '@/lib/tube-music'
import { gateBlocks, LIMITS } from '@/lib/account-gate'
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware'
import { decodeEntities, type MusicVideo } from '@/lib/youtube-music'
import { smartShuffle } from '@/lib/smart-shuffle'
import { isBlocked } from '@/store/blockStore'

export type { MusicVideo }

export interface SavedTrack extends MusicVideo {
  savedAt: number
  album?: string
  artist?: string
}

/** Álbum guardado en la biblioteca con su ♥ (sus canciones NO quedan con ♥: eso es Me gusta) */
export interface SavedAlbum {
  id: string
  title: string
  artist: string
  cover: string
  tracks: MusicVideo[]
  savedAt: number
}

/**
 * Antes, guardar un álbum le ponía ♥ a cada canción. 3 o más canciones del mismo álbum con ♥ en el
 * mismo instante (menos de 5 s) eran un álbum guardado: pasan a Álbumes guardados y quedan sin ♥.
 */
export function splitHeartedAlbums(saved: SavedTrack[], savedAlbums: SavedAlbum[]) {
  const groups = new Map<string, SavedTrack[]>()
  for (const t of saved) {
    if (!t.album) continue
    const k = `${t.album}||${t.artist ?? ''}`.toLowerCase()
    groups.set(k, [...(groups.get(k) ?? []), t])
  }
  const moved = new Set<string>()
  const albums: SavedAlbum[] = []
  const known = new Set(savedAlbums.map((a) => a.id))
  for (const list of Array.from(groups.values())) {
    const times = list.map((t) => t.savedAt)
    if (list.length < 3 || Math.max(...times) - Math.min(...times) > 5000) continue
    list.forEach((t) => moved.add(t.id))
    const id = `split-${list[0].album}-${list[0].artist ?? ''}`
    if (known.has(id)) continue
    albums.push({
      id,
      title: list[0].album!,
      artist: list[0].artist ?? list[0].channelTitle,
      cover: list[0].thumbnail,
      tracks: [...list].reverse().map(({ savedAt: _s, ...t }) => t),
      savedAt: Math.min(...times),
    })
  }
  if (!moved.size) return { saved, savedAlbums }
  return { saved: saved.filter((t) => !moved.has(t.id)), savedAlbums: [...albums, ...savedAlbums] }
}

export interface HistoryEntry extends MusicVideo {
  playedAt: number
  plays: number
  artist?: string
  album?: string
}

const MAX_HISTORY = 80

// Fisher-Yates: mezcla una copia de la lista
// Aleatorio repartido: todas las canciones, sin artistas ni discos seguidos (lib/smart-shuffle)
const shuffled = <T extends MusicVideo>(list: T[]): T[] => smartShuffle(list)

interface MusicState {
  queue: MusicVideo[]
  currentIndex: number
  isPlaying: boolean
  volume: number
  isMuted: boolean
  played: number
  duration: number
  isVisible: boolean
  isQueueOpen: boolean
  seekCallback: ((fraction: number) => void) | null
  saved: SavedTrack[]
  savedAlbums: SavedAlbum[]
  /** Ya se separaron los álbumes guardados antes como ♥ en cada canción */
  albumsSplit: boolean
  toggleAlbum: (album: Omit<SavedAlbum, 'savedAt'>) => void
  history: HistoryEntry[]
  audioBoost: boolean
  // Modo audio: reproduce solo el sonido con un <audio> propio (sigue en segundo plano)
  audioMode: boolean
  // Radio: al llegar al final de la cola se añade música parecida automáticamente
  radioEnabled: boolean
  repeatMode: 'off' | 'all' | 'one'
  // Pide al reproductor abrir la pantalla completa (p. ej. al abrir un enlace compartido)
  fullPlayerRequested: boolean
  shuffle: boolean
  // Populated after zustand rehydrates from localStorage on the client.
  // Used by the player bar to resume the previous playback position.
  resumeAt: number
  /** Cuántas veces se puso a sonar una lista nueva (para «lo último que escuchaste» del inicio) */
  playGen: number
  /** Pista que ya está sonando de verdad (para mostrar "cargando" en la tarjeta tocada) */
  soundingId: string | null
  hasHydrated: boolean
}

interface MusicActions {
  play: (videos: MusicVideo[], startIndex?: number) => void
  addToQueue: (video: MusicVideo) => void
  /** Agregar a la cola: a continuación de lo que suena (next) o al final. Devuelve cuántas se agregaron. */
  enqueue: (videos: MusicVideo[], next: boolean) => number
  appendToQueue: (videos: MusicVideo[]) => number
  /** Radio infinita: olvida las canciones ya escuchadas más antiguas (la cola no crece sin fin) */
  trimPlayed: (keep: number) => void
  setRadioEnabled: (v: boolean) => void
  cycleRepeat: () => void
  requestFullPlayer: (v: boolean) => void
  toggleShuffle: () => void
  removeFromQueue: (index: number) => void
  /** Cambia el video de una pista (otra subida de la misma canción) sin moverla en la cola */
  replaceTrackId: (index: number, newId: string) => void
  /** Una canción "pendiente" del catálogo ya tiene su video */
  resolvePending: (pendingId: string, newId: string) => void
  playIndex: (index: number) => void
  playNext: () => void
  /** Saca de la cola lo oculto («No me interesa») */
  purgeBlocked: () => void
  playPrev: () => void
  togglePlay: () => void
  setIsPlaying: (v: boolean) => void
  setVolume: (v: number) => void
  toggleMute: () => void
  setPlayed: (p: number) => void
  setSoundingId: (id: string | null) => void
  setDuration: (d: number) => void
  registerSeek: (fn: (fraction: number) => void) => void
  seekTo: (fraction: number) => void
  toggleQueue: () => void
  dismiss: () => void
  saveTrack: (video: MusicVideo) => void
  removeSaved: (id: string) => void
  toggleSaved: (video: MusicVideo) => void
  isSaved: (id: string) => boolean
  playSaved: (startIndex?: number) => void
  recordPlay: (video: MusicVideo) => void
  clearHistory: () => void
  removeFromHistory: (id: string) => void
  setAudioBoost: (v: boolean) => void
  setAudioMode: (v: boolean) => void
  consumeResume: () => number
  setHasHydrated: (v: boolean) => void
}

type MusicStore = MusicState & MusicActions

/**
 * Sin el segundo de inicio de una sola vez: «startAt» (un video que pasó a audio desde el segundo
 * en que iba) y «forceAudio» valen para ESA vez. Guardados en Me gusta o en el historial, la
 * canción empezaba siempre a mitad (p. ej. en el segundo 20) al tocarla después
 */
function once<T extends MusicVideo>(v: T): T {
  // («isVideo»: el video que se seguía viendo en la ventana chica; guardado en Me gusta o en el
  // historial convertía la canción en video y en la app el teléfono se detenía al llegar a ella)
  if (!('startAt' in v) && !('forceAudio' in v) && !('isVideo' in v)) return v
  const { startAt: _s, forceAudio: _f, isVideo: _v, ...rest } = v as T & { startAt?: number; forceAudio?: boolean; isVideo?: boolean }
  return rest as T
}

/**
 * «Artista - Canción»: separa en el primer guion que NO está dentro de un paréntesis o corchete.
 * («Hellraiser (30th Anniversary Edition - Official Animated Video)» no tiene artista en el
 * título: antes se cortaba ahí y la canción quedaba como «Official Animated Video)»)
 */
export function splitTitle(title: string): { artist?: string; song: string } {
  let depth = 0
  for (let i = 0; i < title.length; i++) {
    const c = title[i]
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1)
    else if (depth === 0 && /[-–—|]/.test(c) && title[i - 1] === ' ' && title[i + 1] === ' ') {
      const artist = title.slice(0, i).trim()
      const song = title.slice(i + 1).trim()
      if (artist && song) return { artist, song }
    }
  }
  return { song: title }
}

// Heuristics: extract artist and album from a YouTube music video's title/channel.
// Titles usually look like: "Artist - Song (Official Video) [Album Name]"
//                         | "Artist | Song - Album"
//                         | "Song - Artist" (less common)
export function parseTrackMeta(video: MusicVideo): { artist: string; album?: string } {
  const rawTitle = video.title || ''
  const rawChannel = video.channelTitle || ''
  let channel = rawChannel.replace(/\s*-?\s*(Topic|VEVO|Official)\s*$/i, '').trim()
  // Canales VEVO van todo junto: «OzzyOsbourneVEVO» → «Ozzy Osbourne»
  if (/vevo$/i.test(rawChannel) && !/\s/.test(channel)) channel = channel.replace(/([a-z])([A-Z])/g, '$1 $2')

  // Canciones del catálogo de álbumes ya traen su álbum
  let album: string | undefined = video.album
  const bracket = rawTitle.match(/\[([^\]]+)\]/)
  if (bracket && !album) {
    const inside = bracket[1].trim()
    if (!/official|video|audio|lyrics|hd|4k|mv|m\/v/i.test(inside)) {
      album = inside
    }
  }
  if (!album) {
    const albumTag = rawTitle.match(/(?:album|from the album)\s*[:\-]\s*["“]?([^"”()\-|]+)["”]?/i)
    if (albumTag) album = albumTag[1].trim()
  }

  let artist = channel
  const split = splitTitle(rawTitle)
  if (split.artist && split.artist.length < 60) artist = split.artist
  if (!artist) artist = channel || 'Desconocido'

  return { artist, album }
}

// Guardado en el teléfono "diferido": antes se escribía todo (cola, historial, biblioteca) en
// cada cambio, varias veces por segundo, y eso trababa la app. Ahora se escribe como mucho una
// vez por segundo y siempre al salir o bloquear la pantalla.
function deferredStorage<S>(): PersistStorage<S> {
  let pending: { name: string; value: StorageValue<S> } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  // Lo último escrito completo: si solo cambió la posición de la canción (cada segundo mientras
  // suena) se guarda un dato pequeño aparte, en vez de volver a escribir la biblioteca entera
  // (con una biblioteca grande eran ~500 KB por segundo: trabajo pesado justo mientras suena)
  let lastFull: Record<string, unknown> | null = null
  const onlyPlayedChanged = (state: Record<string, unknown>) =>
    !!lastFull && Object.keys(state).every((k) => k === 'played' || state[k] === lastFull![k]) && Object.keys(lastFull).length === Object.keys(state).length
  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    if (!pending) return
    const { name, value } = pending
    pending = null
    const state = (value as { state?: Record<string, unknown> }).state ?? {}
    try {
      if (onlyPlayedChanged(state)) {
        localStorage.setItem(`${name}:played`, String(state.played ?? 0))
        return
      }
      localStorage.setItem(name, JSON.stringify(value))
      localStorage.removeItem(`${name}:played`)
      lastFull = { ...state }
    } catch {}
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush())
  }
  return {
    getItem: (name) => {
      try {
        const raw = localStorage.getItem(name)
        if (!raw) return null
        const value = JSON.parse(raw) as StorageValue<S>
        // La posición más reciente (guardada aparte)
        const played = localStorage.getItem(`${name}:played`)
        const st = (value as unknown as { state?: Record<string, unknown> }).state
        if (played != null && st) st.played = Number(played) || 0
        return value
      } catch {
        return null
      }
    },
    setItem: (name, value) => {
      pending = { name, value }
      timer ??= setTimeout(flush, 1000)
    },
    removeItem: (name) => {
      pending = null
      lastFull = null
      try {
        localStorage.removeItem(name)
        localStorage.removeItem(`${name}:played`)
      } catch {}
    },
  }
}

export const useMusicStore = create<MusicStore>()(
  persist(
    (set, get) => ({
      queue: [],
      currentIndex: 0,
      isPlaying: false,
      volume: 0.8,
      isMuted: false,
      played: 0,
      duration: 0,
      isVisible: false,
      isQueueOpen: false,
      seekCallback: null,
      saved: [],
      savedAlbums: [],
      albumsSplit: false,
      toggleAlbum: (album) => {
        const { savedAlbums } = get()
        if (savedAlbums.some((a) => a.id === album.id)) set({ savedAlbums: savedAlbums.filter((a) => a.id !== album.id) })
        else set({ savedAlbums: [{ ...album, savedAt: Date.now() }, ...savedAlbums] })
      },
      history: [],
      audioBoost: false,
      audioMode: true,
      radioEnabled: true,
      repeatMode: 'off',
      fullPlayerRequested: false,
      shuffle: false,
      resumeAt: 0,
      playGen: 0,
      soundingId: null,
      hasHydrated: false,

      play: (all, startIndex0 = 0) => {
        // Lo oculto («No me interesa») no entra a la cola, salvo la canción que se tocó a propósito
        // (el segundo de inicio solo vale para la que se tocó; las demás empiezan desde 0)
        const all1 = all.map((v, i) => (i === startIndex0 ? v : once(v)))
        const start0 = all1[startIndex0]
        const videos = all1.filter((v, i) => i === startIndex0 || !isBlocked(v))
        const startIndex = start0 ? Math.max(0, videos.indexOf(start0)) : 0
        const start = videos[startIndex]
        // En aleatorio: suena la elegida y después el resto de la lista en orden al azar
        const queue =
          get().shuffle && start && !start.streamUrl
            ? [start, ...shuffled(videos.filter((_, i) => i !== startIndex))]
            : videos
        const currentIndex = queue === videos ? startIndex : 0
        set({ queue, currentIndex, isPlaying: true, isVisible: true, played: 0, duration: 0, resumeAt: 0, playGen: get().playGen + 1 })
        if (start) get().recordPlay(start)
      },

      appendToQueue: (videos) => {
        const { queue } = get()
        const inQueue = new Set(queue.map((v) => v.id))
        const fresh = videos.filter((v) => !inQueue.has(v.id) && !isBlocked(v) && inQueue.add(v.id))
        if (fresh.length > 0) {
          const { shuffle, currentIndex } = get()
          // En aleatorio, lo que añade la radio se mezcla con lo que queda por sonar, pero la que
          // sigue no cambia: ya se está preparando para sonar al instante (si cambiaba, la nueva
          // siguiente no estaba lista y tardaba en empezar)
          const keep = Math.min(queue.length, currentIndex + 2)
          set({
            queue: shuffle
              ? [...queue.slice(0, keep), ...shuffled([...queue.slice(keep), ...fresh])]
              : [...queue, ...fresh],
          })
        }
        return fresh.length
      },

      trimPlayed: (keep) => {
        const { queue, currentIndex } = get()
        if (currentIndex <= keep) return
        const cut = currentIndex - keep
        set({ queue: queue.slice(cut), currentIndex: currentIndex - cut })
      },

      setRadioEnabled: (v) => set({ radioEnabled: v }),

      requestFullPlayer: (v) => set({ fullPlayerRequested: v }),

      cycleRepeat: () =>
        set((s) => ({ repeatMode: s.repeatMode === 'off' ? 'all' : s.repeatMode === 'all' ? 'one' : 'off' })),

      // Al activar "mezclar" se reordena al azar lo que queda por sonar
      toggleShuffle: () => {
        const { shuffle, queue, currentIndex } = get()
        if (!shuffle) {
          set({ shuffle: true, queue: [...queue.slice(0, currentIndex + 1), ...shuffled(queue.slice(currentIndex + 1))] })
        } else {
          set({ shuffle: false })
        }
      },

      addToQueue: (video) => {
        const { queue, isVisible } = get()
        if (!isVisible) {
          set({ queue: [video], currentIndex: 0, isPlaying: true, isVisible: true, played: 0, duration: 0, resumeAt: 0 })
          get().recordPlay(video)
        } else {
          set({ queue: [...queue, video] })
        }
      },

      enqueue: (videos, next) => {
        const unique = videos.filter((v, i, a) => a.findIndex((x) => x.id === v.id) === i)
        // (Una canción oculta agregada a mano sí entra; de una lista, no)
        const list = unique.length > 1 ? unique.filter((v) => !isBlocked(v)) : unique
        if (!list.length) return 0
        const { queue, currentIndex, isVisible } = get()
        if (!isVisible || !queue.length) {
          get().play(list, 0)
          return list.length
        }
        const ids = new Set(list.map((v) => v.id))
        // Si ya estaban por sonar, se mueven (no quedan repetidas); lo que suena no se toca
        const before = queue.slice(0, currentIndex + 1)
        const after = queue.slice(currentIndex + 1).filter((v) => !ids.has(v.id))
        const add = list.filter((v) => !before.some((b, i) => i === currentIndex && b.id === v.id))
        set({ queue: next ? [...before, ...add, ...after] : [...before, ...after, ...add] })
        return add.length
      },

      purgeBlocked: () => {
        const { queue, currentIndex } = get()
        const cur = queue[currentIndex]
        const after = queue.slice(currentIndex + 1).filter((v) => !isBlocked(v))
        const next = [...queue.slice(0, currentIndex + 1), ...after]
        if (next.length !== queue.length) set({ queue: next })
        // Lo que suena ahora quedó oculto: se pasa a la siguiente
        if (cur && isBlocked(cur)) {
          if (currentIndex < next.length - 1) get().playNext()
          else set({ isPlaying: false })
        }
      },

      removeFromQueue: (index) => {
        const { queue, currentIndex } = get()
        const newQueue = queue.filter((_, i) => i !== index)
        let newIndex = currentIndex
        if (index < currentIndex) newIndex = currentIndex - 1
        else if (index === currentIndex) newIndex = Math.min(currentIndex, newQueue.length - 1)
        if (newQueue.length === 0) {
          set({ queue: [], isVisible: false, isPlaying: false, currentIndex: 0 })
        } else {
          set({ queue: newQueue, currentIndex: Math.max(0, newIndex), played: 0 })
        }
      },

      playIndex: (index) => {
        const { queue } = get()
        if (index >= 0 && index < queue.length) {
          set({ currentIndex: index, isPlaying: true, played: 0, duration: 0, resumeAt: 0 })
          get().recordPlay(queue[index])
        }
      },

      playNext: () => {
        const { currentIndex, queue } = get()
        // Se salta lo oculto que haya quedado en la cola
        let nextIdx = currentIndex + 1
        while (nextIdx < queue.length - 1 && isBlocked(queue[nextIdx])) nextIdx++
        if (nextIdx < queue.length && !isBlocked(queue[nextIdx])) {
          set({ currentIndex: nextIdx, isPlaying: true, played: 0, duration: 0, resumeAt: 0 })
          get().recordPlay(queue[nextIdx])
        } else if (get().repeatMode === 'all' && queue.length > 0) {
          // Repetir todo: vuelve al inicio (en aleatorio, con un orden nuevo)
          const nextQueue = get().shuffle && queue.length > 2 ? shuffled(queue) : queue
          set({ queue: nextQueue, currentIndex: 0, isPlaying: true, played: 0, duration: 0, resumeAt: 0 })
          get().recordPlay(nextQueue[0])
        } else {
          set({ isPlaying: false })
        }
      },

      playPrev: () => {
        const { currentIndex, played, seekCallback, queue } = get()
        if (played > 0.05) {
          seekCallback?.(0)
          set({ played: 0 })
        } else if (currentIndex > 0) {
          const prevIdx = currentIndex - 1
          set({ currentIndex: prevIdx, isPlaying: true, played: 0, duration: 0, resumeAt: 0 })
          get().recordPlay(queue[prevIdx])
        }
      },

      togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),
      setIsPlaying: (v) => set({ isPlaying: v }),

      setVolume: (v) => set({ volume: v, isMuted: v === 0 }),
      toggleMute: () => set((s) => ({ isMuted: !s.isMuted })),

      setPlayed: (p) => set({ played: p }),
      setSoundingId: (id) => {
        if (get().soundingId !== id) set({ soundingId: id })
      },

      resolvePending: (pendingId, newId) => {
        const { queue } = get()
        if (!queue.some((t) => t.id === pendingId)) return
        const next = queue.map((t) => (t.id === pendingId ? { ...t, id: newId, pending: undefined } : t))
        set({ queue: next })
        const cur = next[get().currentIndex]
        if (cur?.id === newId) get().recordPlay(cur)
      },

      replaceTrackId: (index, newId) => {
        const queue = get().queue.slice()
        if (!queue[index]) return
        queue[index] = { ...queue[index], id: newId }
        set({ queue })
      },
      setDuration: (d) => set({ duration: d }),

      registerSeek: (fn) => set({ seekCallback: fn }),
      seekTo: (fraction) => {
        const { seekCallback } = get()
        seekCallback?.(fraction)
        set({ played: fraction })
      },

      toggleQueue: () => set((s) => ({ isQueueOpen: !s.isQueueOpen })),

      dismiss: () =>
        set({ isVisible: false, isPlaying: false, queue: [], currentIndex: 0, played: 0, duration: 0, isQueueOpen: false, resumeAt: 0 }),

      saveTrack: (video) => {
        const { saved } = get()
        if (saved.some((t) => t.id === video.id)) return
        const meta = parseTrackMeta(video)
        const track: SavedTrack = { ...once(video), savedAt: Date.now(), artist: meta.artist, album: meta.album }
        set({ saved: [track, ...saved] })
      },

      removeSaved: (id) => {
        set({ saved: get().saved.filter((t) => t.id !== id) })
      },

      toggleSaved: (video) => {
        // Video de PulsoTube que no es música: a «Videos que me gustan» (no se mezcla con tus canciones)
        if (video.tube && !isMusicTrack(video)) {
          useVideoStore.getState().toggle('liked', { id: video.id, title: video.title, channelTitle: video.channelTitle, thumbnail: video.thumbnail })
          return
        }
        const { saved } = get()
        if (saved.some((t) => t.id === video.id)) {
          set({ saved: saved.filter((t) => t.id !== video.id) })
        } else {
          // Sin cuenta (modo limitado): Me gusta tiene tope
          if (saved.length >= LIMITS.liked && gateBlocks(`guardar más de ${LIMITS.liked} canciones en Me gusta`)) return
          const meta = parseTrackMeta(video)
          const track: SavedTrack = { ...once(video), savedAt: Date.now(), artist: meta.artist, album: meta.album }
          set({ saved: [track, ...saved] })
        }
      },

      isSaved: (id) => get().saved.some((t) => t.id === id),

      playSaved: (startIndex = 0) => {
        const { saved } = get()
        if (saved.length === 0) return
        const queue = saved.map(({ savedAt: _savedAt, artist: _artist, album: _album, ...v }) => v)
        set({
          queue,
          currentIndex: Math.min(Math.max(0, startIndex), saved.length - 1),
          isPlaying: true,
          isVisible: true,
          played: 0,
          duration: 0,
          resumeAt: 0,
        })
        const start = queue[Math.min(Math.max(0, startIndex), queue.length - 1)]
        if (start) get().recordPlay(start)
      },

      recordPlay: (video) => {
        // Las pendientes se anotan cuando ya tienen su video (en resolvePending)
        if (video.pending) return
        // Los audios desde enlaces no son de YouTube: no sirven para las recomendaciones
        if (video.audioUrl) return
        // Las radios en vivo no cuentan para el historial ni para "Para ti"
        if (video.streamUrl) return
        // Videos de PulsoTube que no son música (explicaciones, noticias…): no van a «Escuchado
        // recientemente» (de ahí salen «Hecho para ti» y la radio: se mezclaban con las canciones)
        if (video.tube && !isMusicTrack(video)) return
        const meta = parseTrackMeta(video)
        const { history } = get()
        const existing = history.find((h) => h.id === video.id)
        const entry: HistoryEntry = {
          ...once(video),
          artist: meta.artist,
          album: meta.album,
          playedAt: Date.now(),
          plays: (existing?.plays ?? 0) + 1,
        }
        const rest = history.filter((h) => h.id !== video.id)
        set({ history: [entry, ...rest].slice(0, MAX_HISTORY) })
      },

      clearHistory: () => set({ history: [] }),
      removeFromHistory: (id) => set({ history: get().history.filter((h) => h.id !== id) }),

      setAudioBoost: (v) => set({ audioBoost: v }),
      setAudioMode: (v) => set({ audioMode: v }),

      consumeResume: () => {
        const { resumeAt } = get()
        if (resumeAt > 0) set({ resumeAt: 0 })
        return resumeAt
      },

      setHasHydrated: (v) => set({ hasHydrated: v }),
    }),
    {
      name: 'carlospn-music-store',
      storage: deferredStorage<Partial<MusicState>>(),
      version: 4,
      // v3 encendió «Alta calidad» para todos: en discos de archive.org buscaba el original pesado
      // y demoraba ~10 s en empezar cada canción. v4 la deja como estaba (apagada, se enciende a mano)
      migrate: (persisted, from) => {
        const st = (persisted ?? {}) as Partial<MusicState>
        if (from === 3) st.audioBoost = false
        return st as MusicState
      },
      partialize: (state) => ({
        saved: state.saved,
        savedAlbums: state.savedAlbums,
        albumsSplit: state.albumsSplit,
        volume: state.volume,
        isMuted: state.isMuted,
        queue: state.queue,
        currentIndex: state.currentIndex,
        isVisible: state.isVisible,
        played: state.played,
        history: state.history,
        audioBoost: state.audioBoost,
        audioMode: state.audioMode,
        radioEnabled: state.radioEnabled,
        repeatMode: state.repeatMode,
        shuffle: state.shuffle,
      }),
      onRehydrateStorage: () => (state) => {
        // Browsers block autoplay on cold load; keep paused and remember the
        // position so the player can seek back when the user hits play.
        if (state) {
          // Títulos guardados antes de decodificar las entidades HTML de YouTube
          const clean = <T extends MusicVideo>(v: T): T => ({
            ...v,
            title: decodeEntities(v.title),
            channelTitle: decodeEntities(v.channelTitle),
          })
          state.queue = state.queue.map(clean)
          // (Me gusta y el historial que quedaron con un segundo de inicio: desde 0)
          state.history = state.history.map((v) => once(clean(v)))
          state.saved = state.saved.map((v) => once(clean(v)))
          state.savedAlbums = state.savedAlbums ?? []
          // Antes, guardar un álbum le ponía ♥ a cada canción: se separan una vez
          if (!state.albumsSplit) {
            const r = splitHeartedAlbums(state.saved, state.savedAlbums)
            state.saved = r.saved
            state.savedAlbums = r.savedAlbums
            state.albumsSplit = true
          }
          state.isPlaying = false
          state.resumeAt = state.played || 0
          state.duration = 0
          state.hasHydrated = true
        }
      },
    }
  )
)
