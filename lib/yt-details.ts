'use client'

import { useEffect, useState } from 'react'
import { cachedJson } from '@/lib/client-cache'

// Año, reproducciones y duración de varios videos (una consulta a YouTube por cada 50; guardado un día)
export interface YtDetail {
  year: string
  views: number
  duration: string
}

const known = new Map<string, YtDetail>()

function isoDur(iso: string): string {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '')
  if (!m) return ''
  const h = Number(m[1] || 0), mi = Number(m[2] || 0), s = Number(m[3] || 0)
  if (!h && !mi && !s) return ''
  return h ? `${h}:${String(mi).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${mi}:${String(s).padStart(2, '0')}`
}

type Item = { id: string; snippet?: { publishedAt?: string }; statistics?: { viewCount?: string }; contentDetails?: { duration?: string } }

export function useYtDetails(ids: string[]): Map<string, YtDetail> {
  const [, setTick] = useState(0)
  const key = ids.join(',')
  useEffect(() => {
    const want = ids.filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id) && !known.has(id))
    if (!want.length) return
    let alive = true
    const chunks: string[][] = []
    for (let i = 0; i < want.length; i += 50) chunks.push(want.slice(i, i + 50))
    Promise.all(
      chunks.map((c) =>
        cachedJson<{ items?: Item[] }>(`/api/youtube/details?ids=${[...c].sort().join(',')}`, 24 * 3600_000, (d) => !!d?.items?.length).then((d) => {
          for (const it of d?.items ?? [])
            known.set(it.id, { year: (it.snippet?.publishedAt || '').slice(0, 4), views: Number(it.statistics?.viewCount || 0), duration: isoDur(it.contentDetails?.duration || '') })
        })
      )
    ).then(() => alive && setTick((n) => n + 1))
    return () => {
      alive = false
    }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return known
}

export const views = (n: number) => `${new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 }).format(n)} ${n === 1 ? 'vista' : 'vistas'}`
