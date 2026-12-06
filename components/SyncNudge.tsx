'use client'

import { useEffect, useState } from 'react'
import { userOffsetMs, setUserOffsetMs, AV_EVENT, audioRoute, ROUTE_LABEL, type AudioRoute } from '@/lib/av-sync'

/**
 * Sincronía a la vista (en el menú de calidad del video): si la imagen se ve antes o después del
 * sonido (depende del teléfono y de los audífonos, sobre todo Bluetooth), se ajusta aquí mirando el
 * video; se aplica al instante y queda guardado.
 */
export default function SyncNudge({ dark = false }: { dark?: boolean }) {
  const [off, setOff] = useState(0)
  const [route, setRoute] = useState<AudioRoute>('phone')
  useEffect(() => {
    setOff(userOffsetMs())
    setRoute(audioRoute())
    const on = () => {
      setOff(userOffsetMs())
      setRoute(audioRoute())
    }
    window.addEventListener(AV_EVENT, on)
    return () => window.removeEventListener(AV_EVENT, on)
  }, [])
  const change = (ms: number) => setUserOffsetMs(ms)
  const btn = `h-9 px-3 rounded-full text-xs font-semibold ${dark ? 'bg-white/15 text-white' : 'bg-surface-2 text-white'}`
  return (
    <div className={`mt-1 border-t ${dark ? 'border-white/15' : 'border-white/8'} px-3 pt-2.5 pb-1`}>
      <p className={`text-sm font-semibold ${dark ? 'text-white' : 'text-white'}`}>Sincronía imagen y sonido</p>
      <p className={`text-[11px] leading-tight ${dark ? 'text-white/70' : 'text-slate-300'}`}>Con {ROUTE_LABEL[route]} (se guarda aparte para cada uno)</p>
      <p className={`text-[11px] leading-tight ${dark ? 'text-white/60' : 'text-slate-400'}`}>
        {off === 0 ? 'Automática' : off > 0 ? `Imagen ${(off / 1000).toFixed(1)} s más tarde` : `Imagen ${(-off / 1000).toFixed(1)} s más temprano`} · ajústala mirando el video
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        <button onClick={() => change(off + 100)} className={btn} aria-label="La imagen va adelantada: atrasarla 0,1 s">
          Imagen va antes
        </button>
        <button onClick={() => change(off - 100)} className={btn} aria-label="La imagen va atrasada: adelantarla 0,1 s">
          Imagen va después
        </button>
        {off !== 0 && route !== 'bt' && (
          <button onClick={() => change(0)} className={`${btn} opacity-80`}>
            Auto
          </button>
        )}
      </div>
    </div>
  )
}
