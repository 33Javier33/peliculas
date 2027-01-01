// De dónde viene una canción guardada: lo buscado en PulsoMusic (YouTube y el catálogo), Internet
// Archive (archive.org: discos, conciertos y radios) u otros enlaces (Jamendo, Free Music Archive,
// un MP3 desde un enlace). En la biblioteca se muestran por separado

export type TrackOrigin = 'pulso' | 'archive' | 'links'

const ARCHIVE = /^https?:\/\/([a-z0-9-]+\.)*archive\.org\//i

type T = { id: string; audioUrl?: string; description?: string; archiveRadio?: string }

export function isArchiveTrack(t: T): boolean {
  if (t.archiveRadio) return true
  const a = t.audioUrl || ''
  return ARCHIVE.test(a) || a.includes('/api/archive-best') || ARCHIVE.test(t.description || '')
}

export function trackOrigin(t: T): TrackOrigin {
  if (isArchiveTrack(t)) return 'archive'
  if (t.id.startsWith('link-')) return 'links'
  return 'pulso'
}

export const ORIGIN_LABEL: Record<TrackOrigin, string> = {
  pulso: 'PulsoMusic',
  archive: 'Internet Archive',
  links: 'Enlaces y música libre',
}
