'use client'

import { create } from 'zustand'
import type { IntakeView } from '@/lib/project-intake/types'
import { SETUP_STEP_IDS, type SetupStepId } from '../components/steps/types'
import { questionRound } from './question-round'

export { SETUP_DROP_PARAM, SETUP_PARAM, SETUP_RESUME, setupHref, withoutSetup } from './setup-address'

export interface SetupProgress {
  step: SetupStepId
  position: number
  total: number
  openQuestions: number
  documents: { read: number; total: number } | null
}

export function setupProgressOf(view: IntakeView, step: SetupStepId): SetupProgress | null {
  if (view.status === 'completed') return null
  const { counts } = view
  const documents =
    view.status === 'reading'
      ? { read: view.readingProgress.documentsOpened, total: view.readingProgress.documentsTotal }
      : { read: counts.documentsRead, total: counts.documentsRead + counts.unreadDocuments }
  return {
    step,
    position: SETUP_STEP_IDS.indexOf(step) + 1,
    total: SETUP_STEP_IDS.length,
    openQuestions: questionRound(view).openIds.length,
    documents: documents.total > 0 ? documents : null,
  }
}

interface SetupSheetState {
  progress: Record<string, SetupProgress>
  publish: (projectId: string, progress: SetupProgress | null) => void
}

export const useSetupSheet = create<SetupSheetState>()((set) => ({
  progress: {},
  publish: (projectId, progress) =>
    set((state) => {
      if (progress === null) {
        if (!(projectId in state.progress)) return state
        const rest = { ...state.progress }
        delete rest[projectId]
        return { progress: rest }
      }
      return { progress: { ...state.progress, [projectId]: progress } }
    }),
}))

export function useSetupProgress(projectId: string | null): SetupProgress | null {
  return useSetupSheet((state) => (projectId === null ? null : (state.progress[projectId] ?? null)))
}
