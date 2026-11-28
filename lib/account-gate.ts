'use client'

// Cuenta obligatoria (web y apps): sin cuenta, 30 días libres desde la primera conexión del
// dispositivo; del día 30 al 60, modo limitado; desde el día 60, solo la pantalla para crear la
// cuenta. La fecha la da Supabase (uso_dispositivos.primera_vez): borrar los datos del navegador no
// reinicia el plazo del dispositivo ya registrado. Quien ya usaba la app cuenta desde el día en que
// empezó esta regla (no se bloquea a nadie de golpe).

import { create } from 'zustand'
import { useAccountStore } from '@/store/accountStore'
import { supabasePublic } from '@/lib/supabase-public'

export const FREE_DAYS = 30
export const BLOCK_DAYS = 60
/** Desde cuándo rige la regla (nadie empieza a contar antes) */
const START = Date.parse('2026-11-28T00:00:00Z')
const DAY = 86400_000

// Límites del modo limitado
export const LIMITS = { liked: 30, playlists: 2, songsPerDay: 30 }

const FIRST_KEY = 'cpn-first-seen'
const SERVER_KEY = 'cpn-first-seen-srv'

type GateState = { firstSeen: number; set: (t: number) => void }
const useGateStore = create<GateState>((set) => ({ firstSeen: 0, set: (firstSeen) => set({ firstSeen }) }))

function localFirst(): number {
  try {
    let t = Number(localStorage.getItem(FIRST_KEY)) || 0
    if (!t) {
      t = Date.now()
      localStorage.setItem(FIRST_KEY, String(t))
    }
    return t
  } catch {
    return Date.now()
  }
}

let started = false
/** Al abrir: la fecha guardada y, una vez al día, la del servidor (la más antigua manda) */
export function initGate() {
  if (started || typeof window === 'undefined') return
  started = true
  let t = localFirst()
  try {
    const srv = Number(localStorage.getItem(SERVER_KEY)) || 0
    if (srv) t = Math.min(t, srv)
  } catch {}
  useGateStore.getState().set(t)
  try {
    const today = new Date().toISOString().slice(0, 10)
    if (localStorage.getItem('cpn-first-seen-day') === today) return
    const device = localStorage.getItem('cpn-uso-device')
    if (!device) return
    void supabasePublic()
      .rpc('uso_alta', { p_device: device })
      .then(
        ({ data, error }) => {
          if (error) return
          localStorage.setItem('cpn-first-seen-day', today)
          const srv = data ? Date.parse(String(data)) : 0
          if (!srv) return
          localStorage.setItem(SERVER_KEY, String(srv))
          if (srv < useGateStore.getState().firstSeen) useGateStore.getState().set(srv)
        },
        () => {}
      )
  } catch {}
}

export type GatePhase = 'account' | 'free' | 'limited' | 'blocked'
export interface Gate {
  phase: GatePhase
  /** Días que quedan para el siguiente paso (libre → limitado → bloqueado) */
  daysLeft: number
}

export function computeGate(hasAccount: boolean, firstSeen: number): Gate {
  if (hasAccount) return { phase: 'account', daysLeft: 0 }
  if (!firstSeen) return { phase: 'free', daysLeft: FREE_DAYS }
  const days = (Date.now() - Math.max(firstSeen, START)) / DAY
  if (days < FREE_DAYS) return { phase: 'free', daysLeft: Math.ceil(FREE_DAYS - days) }
  if (days < BLOCK_DAYS) return { phase: 'limited', daysLeft: Math.ceil(BLOCK_DAYS - days) }
  return { phase: 'blocked', daysLeft: 0 }
}

export function useGate(): Gate {
  const token = useAccountStore((s) => s.token)
  const firstSeen = useGateStore((s) => s.firstSeen)
  return computeGate(!!token, firstSeen)
}

export const gateNow = (): Gate => computeGate(!!useAccountStore.getState().token, useGateStore.getState().firstSeen)
/** ¿Está en modo limitado (o bloqueado)? */
export const isLimited = () => {
  const p = gateNow().phase
  return p === 'limited' || p === 'blocked'
}

export const GATE_EVENT = 'cpn-gate'
/** Muestra la ventana «Crea tu cuenta» explicando qué necesita cuenta */
export function askAccount(reason: string) {
  try {
    window.dispatchEvent(new CustomEvent(GATE_EVENT, { detail: reason }))
  } catch {}
}

/** Si está limitado, avisa y devuelve true (la acción no se hace) */
export function gateBlocks(reason: string): boolean {
  if (!isLimited()) return false
  askAccount(reason)
  return true
}

// ===== Tope diario de canciones (modo limitado) =====
const PLAYS_KEY = 'cpn-gate-plays'
/** Una canción nueva empezó: false si ya pasó el tope de hoy */
export function countPlay(id: string): boolean {
  if (!isLimited()) return true
  try {
    const today = new Date().toISOString().slice(0, 10)
    const raw = JSON.parse(localStorage.getItem(PLAYS_KEY) || '{}') as { d?: string; ids?: string[] }
    const ids = raw.d === today ? raw.ids ?? [] : []
    if (ids.includes(id)) return true
    if (ids.length >= LIMITS.songsPerDay) return false
    ids.push(id)
    localStorage.setItem(PLAYS_KEY, JSON.stringify({ d: today, ids }))
  } catch {}
  return true
}
export function playsToday(): number {
  try {
    const today = new Date().toISOString().slice(0, 10)
    const raw = JSON.parse(localStorage.getItem(PLAYS_KEY) || '{}') as { d?: string; ids?: string[] }
    return raw.d === today ? raw.ids?.length ?? 0 : 0
  } catch {
    return 0
  }
}
