import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'

export const ASK_STATES = ['submitted', 'working', 'completed', 'canceled', 'failed', 'rejected'] as const
export type AskState = (typeof ASK_STATES)[number]

export const ASK_LIFECYCLE = defineLifecycle<AskState, 'start' | 'complete' | 'cancel' | 'fail' | 'reject'>({
  id: 'agent-ask',
  initial: 'submitted',
  states: {
    submitted: { on: { start: 'working', complete: 'completed', cancel: 'canceled', fail: 'failed', reject: 'rejected' } },
    working: { on: { complete: 'completed', cancel: 'canceled', fail: 'failed', reject: 'rejected' } },
    completed: { type: 'final' },
    canceled: { type: 'final' },
    failed: { type: 'final' },
    rejected: { type: 'final' },
  },
})

export const TERMINAL_ASK_STATES: ReadonlySet<AskState> = new Set<AskState>(ASK_LIFECYCLE.finalStates)

export const isTerminalAskState = (state: AskState): boolean => TERMINAL_ASK_STATES.has(state)
