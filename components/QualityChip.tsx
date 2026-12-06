'use client'

import SyncNudge from '@/components/SyncNudge'
import { useEffect, useState } from 'react'
import { Settings2, Check } from 'lucide-react'
import { getVideoQuality, setVideoQuality, qualityLabel, VIDEO_QUALITIES, QUALITY_EVENT, type VideoQuality } from '@/lib/video-quality'

/** Botón «Calidad» de la fila del reproductor (se ve cuando hay video): elige la calidad del video */
export default function QualityChip({ className = '' }: { className?: string }) {
  const [q, setQ] = useState<VideoQuality>('auto')
  const [open, setOpen] = useState(false)
  useEffect(() => {
    setQ(getVideoQuality())
    const on = (e: Event) => setQ((e as CustomEvent<VideoQuality>).detail)
    window.addEventListener(QUALITY_EVENT, on)
    return () => window.removeEventListener(QUALITY_EVENT, on)
  }, [])
  return (
    <>
      <button onClick={() => setOpen(true)} className={className} aria-label={`Calidad del video: ${qualityLabel(q)}`}>
        <Settings2 className="w-5 h-5" /> {q === 'auto' ? 'Calidad: Auto' : qualityLabel(q)}
      </button>
      {open && (
        <div className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Calidad del video">
          <button className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} aria-label="Cerrar" />
          <div className="relative w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-surface-1 border border-white/10 p-2 pb-[max(env(safe-area-inset-bottom),12px)] max-h-[90dvh] overflow-y-auto">
            <p className="px-3 pt-2 pb-1 text-white font-bold font-display">Calidad del video</p>
            {VIDEO_QUALITIES.map((x) => (
              <button
                key={x.id}
                onClick={() => {
                  setOpen(false)
                  if (x.id !== q) setVideoQuality(x.id)
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left ${x.id === q ? 'bg-white/10' : 'hover:bg-white/5'}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-white text-sm font-semibold">{x.label}</span>
                  <span className="block text-slate-400 text-xs">{x.desc}</span>
                </span>
                {x.id === q && <Check className="w-4 h-4 text-white" />}
              </button>
            ))}
            <SyncNudge />
          </div>
        </div>
      )}
    </>
  )
}
