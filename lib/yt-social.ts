'use client'

import { useEffect, useState } from 'react'

// Números y comentarios de YouTube de una canción (/api/social), compartidos entre el reproductor y
// la ventana de comentarios: se piden una sola vez por canción (no gasta de más el servidor).

export interface YtComment {
  id: string
  author: string
  avatar: string
  text: string
  likes: number
  replies?: number
  at: number
}
export interface YtSocial {
  likes: number | null
  views: number | null
  commentCount: number | null
  commentsOff?: boolean
  comments: YtComment[]
}

const cache = new Map<string, Promise<YtSocial | null>>()

export function loadYtSocial(id: string, recent = false): Promise<YtSocial | null> {
  const key = `${id}|${recent ? 'r' : ''}`
  let p = cache.get(key)
  if (!p) {
    p = fetch(`/api/social?yt=${id}${recent ? '&order=recent' : ''}`)
      .then((r) => r.json())
      .then((d: YtSocial & { error?: string }) => (d && !d.error ? d : null))
      .catch(() => null)
    p.then((d) => !d && cache.delete(key))
    if (cache.size > 60) cache.delete(cache.keys().next().value as string)
    cache.set(key, p)
  }
  return p
}

export function loadYtReplies(parent: string): Promise<YtComment[]> {
  return fetch(`/api/social?replies=${encodeURIComponent(parent)}`)
    .then((r) => r.json())
    .then((d: { replies?: YtComment[] }) => d.replies ?? [])
    .catch(() => [])
}

export function useYtSocial(id: string | undefined, recent = false): YtSocial | null | undefined {
  // undefined: cargando · null: no hay datos
  const [data, setData] = useState<YtSocial | null | undefined>(undefined)
  useEffect(() => {
    setData(id ? undefined : null)
    if (!id) return
    let alive = true
    loadYtSocial(id, recent).then((d) => alive && setData(d))
    return () => {
      alive = false
    }
  }, [id, recent])
  return data
}

export const compactNum = (n: number) => new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
