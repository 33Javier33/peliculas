import { NextRequest, NextResponse } from 'next/server'

// /api/yt-category?ids=a,b,c → { cats: { a: '10', b: '22' } } (categoría de YouTube de cada video;
// 10 = Música). Hasta 50 por consulta (cuesta 1 unidad de la cuota de YouTube) y se guarda 30 días.
export async function GET(request: NextRequest) {
  const ids = (request.nextUrl.searchParams.get('ids') || '')
    .split(',')
    .filter((x) => /^[A-Za-z0-9_-]{11}$/.test(x))
    .slice(0, 50)
  const key = process.env.YOUTUBE_API_KEY
  if (!ids.length || !key) return NextResponse.json({ cats: {} })
  const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet&fields=items(id,snippet(categoryId))&id=${ids.join(',')}&key=${key}`, {
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 2592000 },
  }).catch(() => null)
  const d = (await r?.json().catch(() => null)) as { items?: { id: string; snippet?: { categoryId?: string } }[] } | null
  const cats: Record<string, string> = {}
  for (const it of d?.items ?? []) if (it.snippet?.categoryId) cats[it.id] = it.snippet.categoryId
  return NextResponse.json({ cats }, { headers: Object.keys(cats).length ? { 'Cache-Control': 'public, s-maxage=2592000, stale-while-revalidate=2592000' } : {} })
}
