import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

// Ecualizador: preajuste, ganancia de cada banda (dB) y nivelador de volumen (se recuerda)
export const EQ_BANDS = [
  { freq: 60, label: 'Graves', type: 'lowshelf' as BiquadFilterType },
  { freq: 230, label: 'Medios graves', type: 'peaking' as BiquadFilterType },
  { freq: 910, label: 'Medios', type: 'peaking' as BiquadFilterType },
  { freq: 3600, label: 'Presencia', type: 'peaking' as BiquadFilterType },
  { freq: 14000, label: 'Agudos', type: 'highshelf' as BiquadFilterType },
]

export const EQ_PRESETS: { id: string; name: string; gains: number[] }[] = [
  { id: 'flat', name: 'Normal', gains: [0, 0, 0, 0, 0] },
  { id: 'bass', name: 'Más graves', gains: [7, 4, 0, 0, 0] },
  { id: 'vocal', name: 'Voces', gains: [-2, -1, 3, 4, 1] },
  { id: 'rock', name: 'Rock', gains: [5, 2, -2, 2, 5] },
  { id: 'pop', name: 'Pop', gains: [-1, 2, 4, 2, -1] },
  { id: 'electronic', name: 'Electrónica', gains: [6, 3, 0, 2, 5] },
  { id: 'acoustic', name: 'Acústico', gains: [3, 1, 1, 2, 3] },
  { id: 'classical', name: 'Clásica', gains: [4, 2, -1, 2, 4] },
  { id: 'hiphop', name: 'Hip hop', gains: [6, 4, 0, 1, 2] },
  { id: 'latin', name: 'Latina', gains: [5, 2, 0, 2, 4] },
  { id: 'jazz', name: 'Jazz', gains: [3, 1, 2, 2, 3] },
  { id: 'treble', name: 'Más agudos', gains: [0, 0, 0, 3, 7] },
]

interface EqState {
  enabled: boolean
  preset: string
  gains: number[]
  /** Nivela el volumen (las partes suaves se oyen más y las fuertes no saturan) */
  leveler: boolean
  /** Ventana del ecualizador abierta (no se guarda) */
  open: boolean
  /** ¿La canción que suena pasa por el ecualizador? (no se guarda) */
  applies: boolean
  /** App de Android: estado del ecualizador del teléfono (no se guarda) */
  native: 'ok' | 'busy' | 'unsupported' | null
  setNative: (v: 'ok' | 'busy' | 'unsupported' | null) => void
  /** App de Android: quién aplica el ecualizador (el teléfono o la propia app) */
  engine: 'phone' | 'app'
  setEngine: (v: 'phone' | 'app') => void
  setEnabled: (v: boolean) => void
  setPreset: (id: string) => void
  setGain: (band: number, db: number) => void
  setLeveler: (v: boolean) => void
  /** Automático: cambia el preajuste según el género de cada canción (rock, electrónica…) */
  auto: boolean
  setAuto: (v: boolean) => void
  /** Género detectado de la canción que suena (no se guarda) */
  autoGenre: string | null
  /** Lo usa el automático: pone el preajuste sin apagarse */
  applyAuto: (id: string, genre: string | null) => void
  setOpen: (v: boolean) => void
  setApplies: (v: boolean) => void
}

export const useEqStore = create<EqState>()(
  persist(
    (set, get) => ({
      enabled: false,
      preset: 'flat',
      gains: [0, 0, 0, 0, 0],
      leveler: false,
      open: false,
      applies: false,
      native: null,
      setNative: (native) => set({ native }),
      engine: 'phone',
      setEngine: (engine) => set({ engine }),
      setEnabled: (enabled) => set({ enabled }),
      // Elegir un preajuste o mover una banda a mano apaga el automático
      setPreset: (id) => {
        const p = EQ_PRESETS.find((x) => x.id === id)
        if (p) set({ preset: id, gains: [...p.gains], enabled: true, auto: false })
      },
      setGain: (band, db) => {
        const gains = [...get().gains]
        gains[band] = db
        set({ gains, preset: 'custom', enabled: true, auto: false })
      },
      auto: false,
      setAuto: (auto) => set(auto ? { auto, enabled: true } : { auto }),
      autoGenre: null,
      applyAuto: (id, autoGenre) => {
        const p = EQ_PRESETS.find((x) => x.id === id)
        if (!p) return
        const cur = get()
        if (cur.preset === id && cur.autoGenre === autoGenre) return
        set({ preset: id, gains: [...p.gains], autoGenre })
      },
      setLeveler: (leveler) => set({ leveler, enabled: true }),
      setOpen: (open) => set({ open }),
      setApplies: (applies) => set({ applies }),
    }),
    {
      name: 'cpn-eq',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ enabled: s.enabled, preset: s.preset, gains: s.gains, leveler: s.leveler, engine: s.engine, auto: s.auto }),
      // v1: el ecualizador del teléfono es ahora el liviano (sin chisporroteo): se vuelve a usar
      // aunque antes se hubiera elegido el de la app
      version: 1,
      migrate: (state) => ({ ...(state as object), engine: 'phone' }) as unknown as EqState,
    }
  )
)
