'use client'

import { createContext, useContext } from 'react'
import { create } from 'zustand'
import { SETUP_STEPS, type SetupStep } from '@/lib/project-intake/types'

export interface SetupProgress {
  step: SetupStep
  position: number
  total: number
  openQuestions: number
  /** Set once work can start, whatever step is open: whether the files are still being read. */
  start?: 'reading' | 'read'
  documents: { read: number; total: number } | null
}

/** Every project of the shell whose setup is unfinished, with the step it was left on; null before the first step. */
export type OpenSetups = Readonly<Record<string, SetupStep | null>>

export interface ShownSetup {
  projectId: string
  progress: SetupProgress | null
}

interface SetupProgressState {
  /** What the open page has read since the shell loaded; null is a project whose setup is done. */
  published: Readonly<Record<string, SetupProgress | null>>
  publish: (projectId: string, progress: SetupProgress | null) => void
}

export const useSetupProgressStore = create<SetupProgressState>()((set) => ({
  published: {},
  publish: (projectId, progress) =>
    set((state) =>
      state.published[projectId] === progress ? state : { published: { ...state.published, [projectId]: progress } }
    ),
}))

export function setupStepProgress(step: SetupStep): SetupProgress {
  return {
    step,
    position: SETUP_STEPS.indexOf(step) + 1,
    total: SETUP_STEPS.length,
    openQuestions: 0,
    documents: null,
  }
}

const OpenSetupsContext = createContext<OpenSetups>({})
export const OpenSetupsProvider = OpenSetupsContext.Provider

export function useShownSetup(projectId: string | null | undefined): ShownSetup | null {
  const openSetups = useContext(OpenSetupsContext)
  const published = useSetupProgressStore((state) => (projectId ? state.published[projectId] : undefined))
  if (!projectId || published === null) return null
  if (published) return { projectId, progress: published }
  const step = openSetups[projectId]
  if (step === undefined) return null
  return { projectId, progress: step && setupStepProgress(step) }
}
