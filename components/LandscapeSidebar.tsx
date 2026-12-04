'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { Play, Pause, SkipBack, SkipForward, MonitorPlay, Headphones } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useAppFlavor, appBrand } from '@/lib/app-flavor'
import { usePhoneLandscape } from '@/lib/use-phone-landscape'
import { useLandLayout } from '@/lib/land-layout'
import { useMusicStore } from '@/store/musicStore'
import { items, musicItems, isActive } from '@/components/MobileNav'

// Teléfono acostado con el diseño «Spotify» (Configuración): menú a la izquierda y abajo de él el
// reproductor (carátula, canción y controles). El video, al minimizarlo, flota sobre el reproductor
// de este menú (ver globals.css: [data-land='spotify']).
export default function LandscapeSidebar() {
  const land = usePhoneLandscape()
  const layout = useLandLayout()
  const on = land && layout === 'spotify'
  useEffect(() => {
    const root = document.documentElement
    if (on) root.dataset.land = 'spotify'
    else delete root.dataset.land
    return () => {
      delete root.dataset.land
    }
  }, [on])
  if (!on) return null
  return <Sidebar />
}

function Sidebar() {
  const pathname = usePathname() || ''
  const music = useAppFlavor() === 'music'
  const list = music ? musicItems : items
  const { video, isPlaying, isVisible } = useMusicStore(
    useShallow((s) => ({ video: s.queue[s.currentIndex], isPlaying: s.isPlaying, isVisible: s.isVisible }))
  )
  const st = () => useMusicStore.getState()
  const title = video ? video.title.replace(/^[^-–]+[-–]\s*/, '') || video.title : ''
  const openFull = () => st().requestFullPlayer(true)
  const showVideo = () => {
    st().requestFullPlayer(true)
    // (el reproductor grande abre con el botón «Video» a mano)
  }
  return (
    <aside className="fixed left-0 top-0 bottom-0 z-[79] w-60 bg-black border-r border-white/8 flex flex-col pt-[max(env(safe-area-inset-top),8px)]" aria-label="Menú">
      <p className="px-5 pt-2 pb-3 text-white font-black font-display text-lg truncate">{appBrand()}</p>
      {/* Con el video flotando sobre el reproductor del menú: el menú en una fila de íconos (cabe
          completo arriba del video y se puede seguir navegando) */}
      <nav data-side-compact className="hidden px-1 grid-cols-5 gap-0.5">
        {list.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href)
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center gap-1 rounded-lg py-2 text-[10px] font-semibold ${active ? 'text-white bg-white/10' : 'text-slate-400'}`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-full">{label}</span>
            </Link>
          )
        })}
      </nav>
      <nav data-side-full className="px-2 flex flex-col gap-0.5 overflow-y-auto">
        {list.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href)
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-4 rounded-lg px-3 py-2.5 text-[15px] font-semibold ${active ? 'text-white bg-white/10' : 'text-slate-400 hover:text-white'}`}
            >
              <Icon className="w-6 h-6" />
              {label}
            </Link>
          )
        })}
      </nav>
      <div className="flex-1" />
      {/* Reproductor del menú (como Spotify acostado) */}
      {isVisible && video && (
        <div className="border-t border-white/10 pb-[max(env(safe-area-inset-bottom),6px)]">
          <button onClick={openFull} className="w-full flex items-center gap-3 p-2.5 text-left" aria-label="Abrir reproductor">
            <span className="relative w-14 h-14 shrink-0 rounded-md overflow-hidden bg-surface-2">
              {video.thumbnail && <Image src={video.thumbnail} alt="" fill sizes="56px" className="object-cover" unoptimized={!!video.streamUrl} />}
            </span>
            <span className="min-w-0">
              <span className="block text-white text-sm font-bold truncate">{title}</span>
              <span className="block text-slate-400 text-xs truncate">{video.channelTitle}</span>
            </span>
          </button>
          <div className="flex items-center justify-around px-2 pb-1">
            <button onClick={showVideo} className="w-11 h-11 flex items-center justify-center text-emerald-400" aria-label="Abrir reproductor (canción o video)">
              {video.isVideo ? <MonitorPlay className="w-6 h-6" /> : <Headphones className="w-6 h-6" />}
            </button>
            <button onClick={() => st().playPrev()} className="w-11 h-11 flex items-center justify-center text-white" aria-label="Anterior">
              <SkipBack className="w-6 h-6 fill-white" />
            </button>
            <button onClick={() => st().togglePlay()} className="w-12 h-12 rounded-full bg-white text-black flex items-center justify-center" aria-label={isPlaying ? 'Pausar' : 'Reproducir'}>
              {isPlaying ? <Pause className="w-6 h-6" fill="currentColor" /> : <Play className="w-6 h-6 ml-0.5" fill="currentColor" />}
            </button>
            <button onClick={() => st().playNext()} className="w-11 h-11 flex items-center justify-center text-white" aria-label="Siguiente">
              <SkipForward className="w-6 h-6 fill-white" />
            </button>
          </div>
        </div>
      )}
    </aside>
  )
}
