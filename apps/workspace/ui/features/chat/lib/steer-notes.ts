import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { steerStepId, type TurnView } from '@/lib/turns/turn-fold'

export const STEER_SLOT = 'steer'

export type WaitingNoteState = 'unsent' | 'before-next-step' | 'next-question'

export interface WaitingNote {
  id: string
  text: string
  state: WaitingNoteState
}

/** The notes of a running turn it has not read yet, in the order they were written, each with what becomes of it. */
export const waitingNotesOf = (
  { steers, stepOrder }: Partial<Pick<TurnView, 'steers' | 'stepOrder'>>,
  { answering, offline }: { answering: boolean; offline: boolean }
): WaitingNote[] =>
  Object.entries(steers ?? {}).flatMap(([id, { text, round, later }]): WaitingNote[] => {
    if (round !== undefined) return []
    if (later || answering) return [{ id, text, state: 'next-question' }]
    return [{ id, text, state: offline && !stepOrder?.includes(steerStepId(id)) ? 'unsent' : 'before-next-step' }]
  })

export interface SteerNote {
  id: string
  text: string
  read: boolean
}

export const isSteerStep = (step: Pick<StoredThinkingStep, 'slot'>): boolean => step.slot === STEER_SLOT

export const steerNotesOf = (steps: readonly StoredThinkingStep[]): SteerNote[] =>
  steps.flatMap((step) => {
    const text = isSteerStep(step) ? step.turnEvent?.values?.text?.trim() : undefined
    return text ? [{ id: step.id, text, read: step.turnEvent?.values?.round !== undefined }] : []
  })
