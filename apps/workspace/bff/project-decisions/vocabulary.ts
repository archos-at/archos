import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'

export const DECISION_STATUSES = ['open', 'unconfirmed', 'confirmed', 'outdated', 'not_decided'] as const
export type DecisionStatus = (typeof DECISION_STATUSES)[number]

export const DECISION_LIFECYCLE = defineLifecycle<DecisionStatus, 'decide' | 'record' | 'confirm' | 'reopen' | 'deny' | 'outdate' | 'takeBack' | 'holdAgain'>({
  id: 'project-decision',
  initial: 'unconfirmed',
  bornAs: ['open', 'confirmed'],
  states: {
    open: { on: { decide: 'confirmed', record: 'unconfirmed', deny: 'not_decided' } },
    unconfirmed: { on: { confirm: 'confirmed', reopen: 'open', deny: 'not_decided', outdate: 'outdated' } },
    confirmed: { on: { takeBack: 'unconfirmed', outdate: 'outdated' } },
    outdated: { on: { holdAgain: 'confirmed' } },
    not_decided: { type: 'final' },
  },
})

/** What a reader is told: the stored status, or `replaced` once a confirmed decision took its place, whoever may read that one. */
export const DECISION_STANDINGS = [...DECISION_STATUSES, 'replaced'] as const
export type DecisionStanding = (typeof DECISION_STANDINGS)[number]

export const DECISION_ACTS = ['recorded', 'corrected', 'decided', 'confirmed', 'passed_on', 'denied', 'outdated', 'returned', 'taken_back', 'held_again', 'said_over', 'still_holds', 'replaces_set', 'beside_set', 'attachments_set'] as const
export type DecisionAct = (typeof DECISION_ACTS)[number]
export const ACTS_OF_A_PERSON = ['confirmed', 'passed_on', 'denied', 'outdated', 'returned', 'taken_back', 'held_again', 'said_over', 'still_holds'] as const satisfies readonly DecisionAct[]

export const DECISION_ANSWERS = ['yes', 'someone_else', 'outdated', 'unsure', 'no', 'take_back', 'says_over', 'still_holds'] as const
export type DecisionAnswer = (typeof DECISION_ANSWERS)[number]

/** Whose hand it was: a press here, a yes the person gave to an agent outside, or the agent on its own. */
export const DECISION_SOURCES = ['app', 'elicitation', 'agent'] as const
export type DecisionSource = (typeof DECISION_SOURCES)[number]

export const DECISION_DOCUMENT_KINDS = ['file', 'page'] as const
export type DecisionDocumentKind = (typeof DECISION_DOCUMENT_KINDS)[number]

/** How the document a decision points to stands now, beside how it was when it was attached. */
export const DECISION_DOCUMENT_STATES = ['here', 'changed', 'in-bin', 'deleted', 'no-access'] as const
export type DecisionDocumentState = (typeof DECISION_DOCUMENT_STATES)[number]

export const MAX_DECISION_STATEMENT = 1000
export const MAX_DECISION_REASON = 2000
export const MAX_DECISION_SOURCE = 300
export const MAX_DECIDER_NAME = 120
export const MAX_DECISION_PART = 120
export const MAX_DECISION_FOLDER = 60
export const MAX_REMINDER_NOTE = 200
export const MAX_OVER_NOTE = 200
export const MAX_ATTACHED_AT_ONCE = 10
export const MAX_DECISION_DOCUMENTS = 50
export const MAX_REPLACED_AT_ONCE = 20
export const MAX_BESIDE_AT_ONCE = 20
export const MAX_ANSWERS_AT_ONCE = 50
export const MAX_DECISIONS_PER_PROJECT = 5000

export const DECISION_REFUSAL = {
  moved: 'decision-moved-on',
  notYours: 'not-yours-to-answer',
  notYoursToRemind: 'not-yours-to-remind',
  answerPromised: 'answer-promised',
  remindedToday: 'reminded-today',
  notCorrectable: 'not-yours-to-correct',
  nobodyConfirms: 'nobody-can-confirm',
  notOpen: 'not-an-open-question',
  notWaiting: 'not-waiting-for-an-answer',
  nothingToReplace: 'nothing-to-replace',
  circle: 'replaces-each-other',
  replacedMovedOn: 'replaced-no-longer-holds',
  replacementNotHolding: 'replacement-does-not-hold',
  deciderCannotAnswer: 'decider-cannot-answer',
  sayWhoReads: 'say-who-reads-it',
  tooMany: 'too-many-decisions',
  leadRenames: 'lead-renames-folders',
  folderExists: 'folder-exists',
  coversMore: 'covers-more',
  nothingBeside: 'nothing-to-stand-beside',
  idTaken: 'decision-id-taken',
  nothingToAttachTo: 'nothing-to-attach-to',
  nothingToTakeOff: 'nothing-to-take-off',
  notYoursToTakeOff: 'not-yours-to-take-off',
  tooManyDocuments: 'too-many-documents',
} as const
