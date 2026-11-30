'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { UserRound, X, Lock, Check } from 'lucide-react'
import { appBrand } from '@/lib/app-flavor'
import { useAccountStore } from '@/store/accountStore'
import { useMusicStore } from '@/store/musicStore'
import { initGate, useGate, GATE_EVENT, LIMITS, FREE_DAYS, BLOCK_DAYS } from '@/lib/account-gate'

// Cuenta obligatoria: avisos antes de que termine el plazo sin cuenta, la ventana «Crea tu cuenta»
// cuando algo está limitado y, al final, la pantalla que solo deja crear la cuenta.

const PERKS = [
  'Música sin tope diario de canciones',
  'Sigue sonando con la pantalla bloqueada (app)',
  'Video de las canciones y transmitir a la TV',
  'Descargas para escuchar sin internet',
  'Me gusta, playlists y artistas sin límite, en todos tus dispositivos',
]
const LIMITED = [
  `Hasta ${LIMITS.songsPerDay} canciones al día`,
  'En la app, la música se detiene al bloquear el teléfono o salir',
  'Sin video en el reproductor ni transmitir a la TV',
  'Sin descargas',
  `Me gusta hasta ${LIMITS.liked} canciones, ${LIMITS.playlists} playlists y sin seguir artistas`,
]

const openAccount = () => useAccountStore.getState().setOpen(true)

export default function AccountGate() {
  const gate = useGate()
  const pathname = usePathname() || ''
  const [reason, setReason] = useState<string | null>(null)
  const [bannerOff, setBannerOff] = useState(true)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    initGate()
    setMounted(true)
    const on = (e: Event) => setReason((e as CustomEvent<string>).detail || '')
    window.addEventListener(GATE_EVENT, on)
    return () => window.removeEventListener(GATE_EVENT, on)
  }, [])
  // El aviso se puede cerrar: en el plazo libre vuelve al día siguiente; limitado, al abrir de nuevo
  const bannerKey = gate.phase === 'free' ? `cpn-gate-banner-${new Date().toISOString().slice(0, 10)}` : 'cpn-gate-banner-lim'
  useEffect(() => {
    try {
      setBannerOff((gate.phase === 'free' ? localStorage : sessionStorage).getItem(bannerKey) === '1')
    } catch {
      setBannerOff(false)
    }
  }, [bannerKey, gate.phase])
  // Bloqueado: no suena nada detrás de la pantalla de la cuenta
  const blockedHere = gate.phase === 'blocked' && !(pathname.startsWith('/admin') || pathname.startsWith('/privacidad'))
  useEffect(() => {
    if (!blockedHere) return
    const stop = () => {
      useMusicStore.getState().setIsPlaying(false)
      document.querySelectorAll('audio,video').forEach((a) => (a as HTMLMediaElement).pause())
    }
    stop()
    document.addEventListener('play', stop, true)
    return () => document.removeEventListener('play', stop, true)
  }, [blockedHere])
  // Con la cuenta creada se cierra todo
  useEffect(() => {
    if (gate.phase === 'account') setReason(null)
  }, [gate.phase])

  if (!mounted || gate.phase === 'account' || (pathname.startsWith('/admin') || pathname.startsWith('/privacidad'))) return null
  const brand = appBrand()

  if (gate.phase === 'blocked')
    return (
      <div className="fixed inset-0 z-[119] bg-obsidian flex items-center justify-center px-6" role="dialog" aria-modal="true" aria-label="Crea tu cuenta">
        <div className="max-w-sm w-full text-center">
          <span className="mx-auto w-16 h-16 rounded-full bg-violet-500/20 text-violet-200 flex items-center justify-center">
            <Lock className="w-8 h-8" />
          </span>
          <h1 className="mt-5 text-white text-2xl font-extrabold font-display">Crea tu cuenta para seguir</h1>
          <p className="mt-3 text-slate-300 text-[15px] leading-relaxed">
            Pasaron {BLOCK_DAYS} días usando {brand} sin cuenta. Para seguir escuchando, crea tu cuenta: es gratis y solo pide tu correo.
          </p>
          <Perks />
          <button onClick={openAccount} className="mt-6 w-full h-12 rounded-full bg-white text-black font-bold inline-flex items-center justify-center gap-2">
            <UserRound className="w-5 h-5" /> Crear cuenta o iniciar sesión
          </button>
        </div>
      </div>
    )

  const showBanner = !bannerOff && (gate.phase === 'limited' || gate.daysLeft <= 7)
  return (
    <>
      {showBanner && (
        <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+64px)] z-[60] mx-auto max-w-md rounded-2xl bg-surface-2/95 backdrop-blur-md border border-violet-400/30 shadow-xl shadow-black/40 p-3 flex items-start gap-3">
          <span className="w-9 h-9 shrink-0 rounded-full bg-violet-500/20 text-violet-200 flex items-center justify-center">
            <UserRound className="w-5 h-5" />
          </span>
          <button onClick={() => setReason('')} className="min-w-0 flex-1 text-left">
            <span className="block text-white text-sm font-bold">
              {gate.phase === 'limited' ? 'Modo limitado: crea tu cuenta gratis' : `Te quedan ${gate.daysLeft} ${gate.daysLeft === 1 ? 'día' : 'días'} sin cuenta`}
            </span>
            <span className="block text-slate-400 text-xs mt-0.5">
              {gate.phase === 'limited'
                ? `En ${gate.daysLeft} ${gate.daysLeft === 1 ? 'día' : 'días'} ${brand} solo funcionará con cuenta. Toca para ver qué incluye.`
                : `Después, sin cuenta ${brand} queda limitado. Es gratis: solo tu correo.`}
            </span>
          </button>
          <button onClick={openAccount} className="shrink-0 h-9 px-3.5 rounded-full bg-white text-black text-sm font-bold">
            Crear
          </button>
          <button
            onClick={() => {
              try {
                ;(gate.phase === 'free' ? localStorage : sessionStorage).setItem(bannerKey, '1')
              } catch {}
              setBannerOff(true)
            }}
            className="shrink-0 w-8 h-9 flex items-center justify-center text-slate-400"
            aria-label="Cerrar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {reason !== null && (
        <div className="fixed inset-0 z-[118] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Crea tu cuenta">
          <button className="absolute inset-0 bg-black/65" onClick={() => setReason(null)} aria-label="Cerrar" />
          <div className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-surface-1 border border-white/10 p-5 pb-[max(env(safe-area-inset-bottom),20px)]">
            <button onClick={() => setReason(null)} className="absolute top-3 right-3 w-9 h-9 rounded-full bg-surface-2 flex items-center justify-center text-slate-300" aria-label="Cerrar">
              <X className="w-4 h-4" />
            </button>
            <span className="w-12 h-12 rounded-full bg-violet-500/20 text-violet-200 flex items-center justify-center">
              <UserRound className="w-6 h-6" />
            </span>
            <h2 className="mt-3 text-white text-xl font-bold font-display pr-10">
              {reason ? `Para ${reason} necesitas una cuenta` : gate.phase === 'limited' ? `Sin cuenta, ${brand} está limitado` : 'Crea tu cuenta gratis'}
            </h2>
            <p className="mt-2 text-slate-400 text-sm">
              {gate.phase === 'limited'
                ? `Es gratis y solo pide tu correo. En ${gate.daysLeft} ${gate.daysLeft === 1 ? 'día' : 'días'}, sin cuenta ya no se podrá usar.`
                : `Tienes ${gate.daysLeft} ${gate.daysLeft === 1 ? 'día' : 'días'} más sin cuenta (de ${FREE_DAYS}). Después, sin cuenta queda limitado.`}
            </p>
            {gate.phase === 'limited' && (
              <>
                <p className="mt-4 text-slate-300 text-xs font-bold uppercase tracking-wider">Sin cuenta</p>
                <ul className="mt-2 space-y-1.5">
                  {LIMITED.map((t) => (
                    <li key={t} className="flex gap-2 text-sm text-slate-400">
                      <Lock className="w-4 h-4 shrink-0 mt-0.5" /> {t}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="mt-4 text-slate-300 text-xs font-bold uppercase tracking-wider">Con tu cuenta</p>
            <Perks />
            <button
              onClick={() => {
                setReason(null)
                openAccount()
              }}
              className="mt-5 w-full h-12 rounded-full bg-white text-black font-bold inline-flex items-center justify-center gap-2"
            >
              <UserRound className="w-5 h-5" /> Crear cuenta o iniciar sesión
            </button>
          </div>
        </div>
      )}
    </>
  )
}

function Perks() {
  return (
    <ul className="mt-3 space-y-1.5 text-left">
      {PERKS.map((t) => (
        <li key={t} className="flex gap-2 text-sm text-slate-200">
          <Check className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" /> {t}
        </li>
      ))}
    </ul>
  )
}
