import { create } from 'zustand'

import type { RailMode } from './rail-mode'

export interface RailSide {
  mode: RailMode
  projectId: string | null
}

export interface RailMove extends RailSide {
  path: string
}

const SETTLE_AFTER_MS = 10_000

interface RailSideState {
  pending: RailMove | null
  /** The side the shell stands on; null where no shell is mounted. */
  standing: RailSide | null
  stand: (side: RailSide | null) => void
  begin: (move: RailMove) => void
  settle: () => void
}

let settleTimer: ReturnType<typeof setTimeout> | undefined

export const useRailSide = create<RailSideState>()((set) => ({
  pending: null,
  standing: null,
  stand: (standing) => set({ standing }),
  begin: (pending) => {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(() => set({ pending: null }), SETTLE_AFTER_MS)
    set({ pending })
  },
  settle: () => {
    clearTimeout(settleTimer)
    set({ pending: null })
  },
}))

export function shownSide(pending: RailMove | null, standing: RailSide): RailSide {
  return pending && (pending.mode === 'personal' || pending.projectId !== null) ? pending : standing
}

export function moveTo(side: RailSide, href: string): RailMove {
  return { ...side, path: href.split(/[?#]/)[0]! }
}
