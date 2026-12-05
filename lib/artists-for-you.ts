'use client'

import { useEffect, useMemo, useState } from 'react'
import { cachedJson } from '@/lib/client-cache'
import { useMusicStore } from '@/store/musicStore'
import { useFollowStore } from '@/store/followStore'
import { isArtistBlocked } from '@/store/blockStore'
import { songArtist } from '@/lib/library-radio'
import type { CatalogArtist } from '@/lib/catalog'

// Artistas para ti: parecidos a los que sigues, a los de tus Me gusta y a los que más escuchas.
// Mientras más de tus artistas lo relacionan, más arriba sale. Nunca los que ya sigues ni los ocultos.
export function useMyArtistSeeds(): string[] {
  const follows = useFollowStore((s) => s.artists)
  const saved = useMusicStore((s) => s.saved)
  const history = useMusicStore((s) => s.history)
  return useMemo(() => {
    const score = new Map<string, { name: string; n: number }>()
    const add = (name: string, n: number) => {
      const k = name.trim().toLowerCase()
      if (!k || /various|varios|- topic$/.test(k)) return
      score.set(k, { name: name.trim(), n: (score.get(k)?.n ?? 0) + n })
    }
    follows.forEach((a) => add(a.name, 4))
    saved.slice(0, 200).forEach((t) => add(songArtist(t), 2))
    history.slice(0, 60).forEach((h) => add(h.artist || h.channelTitle, h.plays || 1))
    return Array.from(score.values())
      .sort((a, b) => b.n - a.n)
      .slice(0, 8)
      .map((x) => x.name)
  }, [follows, saved, history])
}

export function useArtistsForYou(): { artists: CatalogArtist[] | null; seeds: string[] } {
  const seeds = useMyArtistSeeds()
  const follows = useFollowStore((s) => s.artists)
  const [artists, setArtists] = useState<CatalogArtist[] | null>(null)
  const key = seeds.join('|')
  useEffect(() => {
    if (!seeds.length) return setArtists([])
    let alive = true
    const mine = new Set([...follows.map((a) => a.name.toLowerCase()), ...seeds.map((s) => s.toLowerCase())])
    Promise.all(seeds.map((name) => cachedJson<{ artists?: CatalogArtist[] }>(`/api/catalog/related?name=${encodeURIComponent(name)}`, 86400_000, (d) => !!d?.artists?.length).catch(() => null))).then((rs) => {
      if (!alive) return
      const tally = new Map<number, { a: CatalogArtist; n: number; best: number }>()
      rs.forEach((r, si) =>
        (r?.artists ?? []).forEach((a, i) => {
          if (mine.has(a.name.toLowerCase()) || isArtistBlocked(a.name)) return
          const cur = tally.get(a.id)
          // Lo relacionan varios de tus artistas → sube; y pesa más la relación de tus artistas favoritos
          const w = (seeds.length - si) / seeds.length + (12 - Math.min(i, 11)) / 24
          tally.set(a.id, { a, n: (cur?.n ?? 0) + 1, best: (cur?.best ?? 0) + w })
        })
      )
      setArtists(Array.from(tally.values()).sort((x, y) => y.n - x.n || y.best - x.best).slice(0, 24).map((x) => x.a))
    })
    return () => {
      alive = false
    }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return { artists, seeds }
}
