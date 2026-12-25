import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'

export const DECISION_STATUSES = ['open', 'unconfirmed', 'confirmed', 'not_decided'] as const
export type DecisionStatus = (typeof DECISION_STATUSES)[number]

export const DECISION_LIFECYCLE = defineLifecycle<DecisionStatus, 'decide' | 'record' | 'confirm' | 'reopen' | 'deny'>({
  id: 'project-decision',
  initial: 'unconfirmed',
  bornAs: ['open', 'confirmed'],
  states: {
    open: { on: { decide: 'confirmed', record: 'unconfirmed', deny: 'not_decided' } },
    unconfirmed: { on: { confirm: 'confirmed', reopen: 'open', deny: 'not_decided' } },
    confirmed: { type: 'final' },
    not_decided: { type: 'final' },
  },
})

/** What a reader is told: the stored status, or `replaced` once a confirmed decision took the place of the whole of it. */
export const DECISION_STANDINGS = [...DECISION_STATUSES, 'replaced'] as const
export type DecisionStanding = (typeof DECISION_STANDINGS)[number]

export const DECISION_BASES = ['in_writing', 'by_word'] as const
export type DecisionBasis = (typeof DECISION_BASES)[number]

export const DECISION_ACTS = ['recorded', 'corrected', 'decided', 'confirmed', 'passed_on', 'denied', 'replaces_set'] as const
export type DecisionAct = (typeof DECISION_ACTS)[number]

export const DECISION_ANSWERS = ['yes', 'someone_else', 'no'] as const
export type DecisionAnswer = (typeof DECISION_ANSWERS)[number]

/** Whose hand it was: a press here, a yes the person gave to an agent outside, or the agent on its own. */
export const DECISION_SOURCES = ['app', 'elicitation', 'agent'] as const
export type DecisionSource = (typeof DECISION_SOURCES)[number]

export const MAX_DECISION_STATEMENT = 1000
export const MAX_DECISION_REASON = 2000
export const MAX_DECISION_SOURCE = 300
export const MAX_DECIDER_NAME = 120
export const MAX_DECISION_PART = 120
export const MAX_REPLACED_AT_ONCE = 20
export const MAX_ANSWERS_AT_ONCE = 50
export const MAX_DECISIONS_PER_PROJECT = 5000

export const DECISION_REFUSAL = {
  moved: 'decision-moved-on',
  notYours: 'not-yours-to-answer',
  notCorrectable: 'not-yours-to-correct',
  nobodyConfirms: 'nobody-can-confirm',
  notOpen: 'not-an-open-question',
  notWaiting: 'not-waiting-for-an-answer',
  nothingToReplace: 'nothing-to-replace',
  circle: 'replaces-each-other',
  deciderCannotAnswer: 'decider-cannot-answer',
  sayWhoReads: 'say-who-reads-it',
  tooMany: 'too-many-decisions',
  idTaken: 'decision-id-taken',
} as const
