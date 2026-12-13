'use client'

import { create } from 'zustand'
import type { SetupStep } from '@/lib/project-intake/types'

export interface SetupProgress {
  step: SetupStep
  position: number
  total: number
  openQuestions: number
  documents: { read: number; total: number } | null
}

export interface ShownSetup {
  projectId: string
  progress: SetupProgress
}

interface SetupProgressState {
  shown: ShownSetup | null
  publish: (projectId: string, progress: SetupProgress | null) => void
}

export const useSetupProgressStore = create<SetupProgressState>()((set) => ({
  shown: null,
  publish: (projectId, progress) =>
    set((state) => {
      if (progress !== null) return { shown: { projectId, progress } }
      return state.shown?.projectId === projectId ? { shown: null } : state
    }),
}))

export function useShownSetup(): ShownSetup | null {
  return useSetupProgressStore((state) => state.shown)
}
