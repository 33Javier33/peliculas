'use client'

import SwipeRow from '@/components/SwipeRow'
import { useEffect, useState } from 'react'
import { ListPlus, Loader2, Play, Check, Info } from 'lucide-react'
import SectionSheet from '@/components/SectionSheet'
import { cachedJson } from '@/lib/client-cache'
import { warmList, hoverWarm } from '@/lib/warm'
import { useMusicStore } from '@/store/musicStore'
import type { MusicVideo } from '@/lib/youtube-music'
import type { CatalogArtist } from '@/lib/catalog'

// Abajo del reproductor (el nombre del artista), como «Relacionado» en YouTube Music:
// más canciones del artista, artistas parecidos y canciones de esos artistas.

interface Top {
  id: string
  title: string
  channel: string
  thumbnail: string
  views: number
}

const compact = (n: number) => new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 }).format(n)

export default function RelatedSheet({
  artist,
  currentId,
  onClose,
  onNavigate,
  onAbout,
}: {
  artist: string
  currentId: string
  onClose: () => void
  /** Cerrar el reproductor e ir a la página (de un artista parecido) */
  onNavigate: (href: string) => void
  /** Abrir «Sobre la canción y el artista» */
  onAbout: () => void
}) {
  const [top, setTop] = useState<MusicVideo[] | null>(null)
  const [artists, setArtists] = useState<CatalogArtist[] | null>(null)
  const [similar, setSimilar] = useState<MusicVideo[] | null>(null)

  useEffect(() => {
    let alive = true
    const q = encodeURIComponent(artist)
    cachedJson<{ tracks?: Top[] }>(`/api/artist-top?name=${q}`, 12 * 3600_000, (d) => !!d?.tracks?.length)
      .then((d) => {
        if (!alive) return
        const list = (d?.tracks ?? []).map((t) => ({ id: t.id, title: t.title, channelTitle: t.channel, thumbnail: t.thumbnail, publishedAt: '', description: '', viewCount: t.views ? String(t.views) : undefined }))
        setTop(list)
        warmList(list.map((t) => t.id), 2)
      })
      .catch(() => alive && setTop([]))
    cachedJson<{ artists?: CatalogArtist[] }>(`/api/catalog/related?name=${q}`, 86400_000, (d) => !!d?.artists?.length)
      .then((d) => alive && setArtists(d?.artists ?? []))
      .catch(() => alive && setArtists([]))
    cachedJson<{ tracks?: MusicVideo[] }>(`/api/catalog/similar?name=${q}`, 3600_000, (d) => !!d?.tracks?.length)
      .then((d) => alive && setSimilar(d?.tracks ?? []))
      .catch(() => alive && setSimilar([]))
    return () => {
      alive = false
    }
  }, [artist])

  const play = (list: MusicVideo[], i: number) => {
    const st = useMusicStore.getState()
    st.play(list, i)
    st.setIsPlaying(true)
    onClose()
  }

  return (
    <SectionSheet
      title={`Más de ${artist}`}
      subtitle="Sus canciones y artistas parecidos"
      onClose={onClose}
      action={
        <button onClick={onAbout} className="h-9 inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 text-sm font-semibold text-slate-200" aria-label={`Sobre la canción y ${artist}`}>
          <Info className="w-4 h-4" /> Sobre {artist.length > 14 ? 'el artista' : artist}
        </button>
      }
    >
      <Section title={`Canciones de ${artist}`} loading={top === null} empty={!!top && !top.length} onPlayAll={top?.length ? () => play(top, 0) : undefined}>
        {top?.map((t, i) => (
          <TrackRow key={t.id} t={t} current={t.id === currentId} sub={t.viewCount ? `${compact(Number(t.viewCount))} reproducciones` : t.channelTitle} onPlay={() => play(top, i)} />
        ))}
      </Section>

      {(artists === null || artists.length > 0) && (
        <div className="mt-7">
          <h3 className="text-white text-lg font-bold mb-3">Artistas similares</h3>
          {artists === null ? (
            <Loader2 className="w-5 h-5 animate-spin text-slate-500" />
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-2 -mx-5 px-5 [scrollbar-width:none]">
              {artists.map((a) => (
                <button key={a.id} onClick={() => onNavigate(`/music/artist/${a.id}`)} className="shrink-0 w-24 text-center group">
                  <span className="block w-24 h-24 rounded-full overflow-hidden bg-surface-2 border border-white/10">
                    {a.picture && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.picture} alt="" loading="lazy" className="w-full h-full object-cover" />
                    )}
                  </span>
                  <span className="block text-white text-sm font-semibold mt-2 line-clamp-2 group-hover:text-violet-300">{a.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-7">
        <Section title="Canciones de artistas similares" loading={similar === null} empty={!!similar && !similar.length} onPlayAll={similar?.length ? () => play(similar, 0) : undefined}>
          {similar?.map((t, i) => (
            <TrackRow key={t.id} t={t} current={t.id === currentId} sub={t.channelTitle} onPlay={() => play(similar, i)} />
          ))}
        </Section>
      </div>
    </SectionSheet>
  )
}

function Section({ title, loading, empty, onPlayAll, children }: { title: string; loading: boolean; empty: boolean; onPlayAll?: () => void; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-3">
        <h3 className="flex-1 min-w-0 text-white text-lg font-bold truncate">{title}</h3>
        {onPlayAll && (
          <button onClick={onPlayAll} className="h-9 inline-flex items-center gap-1.5 rounded-full bg-white px-4 text-sm font-bold text-black">
            <Play className="w-4 h-4" fill="currentColor" /> Reproducir
          </button>
        )}
      </div>
      {loading ? (
        <div className="flex items-center gap-2 py-3 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Buscando…
        </div>
      ) : empty ? (
        <p className="py-2 text-sm text-slate-500">No se encontraron canciones.</p>
      ) : (
        <ol className="flex flex-col">{children}</ol>
      )}
    </section>
  )
}

function TrackRow({ t, sub, current, onPlay }: { t: MusicVideo; sub: string; current: boolean; onPlay: () => void }) {
  const [added, setAdded] = useState(false)
  return (
    <li>
    <SwipeRow track={t} bg="bg-surface-1" queue={false}>
    <div className="flex items-center gap-1">
      <button {...hoverWarm(t.id)} onClick={onPlay} className="min-w-0 flex-1 flex items-center gap-3 rounded-xl px-1 py-2 text-left hover:bg-white/5">
        <span className="relative w-12 h-12 shrink-0 overflow-hidden rounded-md bg-surface-2">
          {t.thumbnail && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={t.thumbnail} alt="" loading="lazy" className="w-full h-full object-cover" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] font-semibold ${current ? 'text-violet-300' : 'text-white'}`}>{t.title}</span>
          <span className="block truncate text-sm text-slate-400">{current ? 'Sonando ahora' : sub}</span>
        </span>
      </button>
      <button
        onClick={() => {
          useMusicStore.getState().enqueue([t], true)
          setAdded(true)
        }}
        className={`w-11 h-11 shrink-0 flex items-center justify-center ${added ? 'text-emerald-300' : 'text-slate-300'}`}
        aria-label={added ? 'Agregada: suena a continuación' : 'Que suene a continuación'}
        title={added ? 'Suena a continuación' : 'Que suene a continuación'}
      >
        {added ? <Check className="w-5 h-5" /> : <ListPlus className="w-5 h-5" />}
      </button>
    </div>
    </SwipeRow>
    </li>
  )
}
