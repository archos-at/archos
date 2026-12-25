import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

export interface QuestionDraft {
  picked: readonly string[]
  files: readonly string[]
  own: string
}

export interface QuestionProgress {
  at: number
  drafts: readonly QuestionDraft[]
}

interface ProgressState {
  open: Readonly<Record<string, QuestionProgress>>
}

const MOST_KEPT = 20

/** How far the person is with each open question. It outlives a reload, so no answer is given twice or lost. */
export const useQuestionProgress = create<ProgressState>()(
  persist((): ProgressState => ({ open: {} }), {
    name: 'open-questions',
    storage: createJSONStorage(() => sessionStorage),
  })
)

export function keepProgress(id: string, progress: QuestionProgress | null): void {
  useQuestionProgress.setState(({ open }) => {
    const { [id]: _before, ...others } = open
    const kept = progress ? [...Object.entries(others), [id, progress] as const] : Object.entries(others)
    return { open: Object.fromEntries(kept.slice(-MOST_KEPT)) }
  })
}

export const forgetProgress = (): void => {
  useQuestionProgress.setState({ open: {} })
}
