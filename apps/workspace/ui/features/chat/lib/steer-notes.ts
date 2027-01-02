import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { steerStepId, type TurnView } from '@/lib/turns/turn-fold'

export const STEER_SLOT = 'steer'

export type WaitingNoteState = 'unsent' | 'before-next-step' | 'next-question'

export interface WaitingNote {
  id: string
  text: string
  state: WaitingNoteState
  withdrawing?: true
}

/** The notes of a running turn it has not read yet, in the order they were written, each with what becomes of it. */
export const waitingNotesOf = (
  { steers, stepOrder }: Partial<Pick<TurnView, 'steers' | 'stepOrder'>>,
  { answering, offline }: { answering: boolean; offline: boolean }
): WaitingNote[] =>
  Object.entries(steers ?? {}).flatMap(([id, { text, round, later, withdrawing, subagentRunId }]): WaitingNote[] => {
    if (round !== undefined || (subagentRunId && !later)) return []
    const note = { id, text, ...(withdrawing && { withdrawing }) }
    if (later || answering) return [{ ...note, state: 'next-question' }]
    return [{ ...note, state: offline && !stepOrder?.includes(steerStepId(id)) ? 'unsent' : 'before-next-step' }]
  })

export interface SteerNote {
  id: string
  text: string
  read: boolean
}

export const isSteerStep = (step: Pick<StoredThinkingStep, 'slot'>): boolean => step.slot === STEER_SLOT

/** The notes to the chat itself, or to one of its subagents. */
export const steerNotesOf = (steps: readonly StoredThinkingStep[], subagentRunId?: string): SteerNote[] =>
  steps.flatMap((step) => {
    const text = isSteerStep(step) && step.subagentRunId === subagentRunId ? step.turnEvent?.values?.text?.trim() : undefined
    return text ? [{ id: step.id, text, read: step.turnEvent?.values?.round !== undefined }] : []
  })
