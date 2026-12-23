import { z } from 'zod'

export const WORK_MODES = ['ask', 'report'] as const
export type WorkMode = (typeof WORK_MODES)[number]

export const DECISION_SOURCES = ['person', 'mode'] as const
export type DecisionSource = (typeof DECISION_SOURCES)[number]

/** Why a call still asks somebody who has safe work done without asking. */
export const ASK_REASONS = [
  'always_asks',
  'deletes_elements',
  'not_rehearsed',
  'overwrites_formulas',
  'no_way_back',
  'outdated',
  'comes_back',
  'changes_readers',
  'changes_for_office',
  'renames_on_clash',
  'could_not_run',
  'not_established',
] as const

export const askReasonSchema = z.object({
  code: z.enum(ASK_REASONS),
  count: z.number().int().min(1).optional(),
  type: z.string().max(60).nullable().optional(),
})
export type AskReason = z.infer<typeof askReasonSchema>

export const MEASURED = ['as_announced', 'otherwise', 'unknown', 'nothing_changed'] as const
export type Measured = (typeof MEASURED)[number]

export const DIFFERENCES = ['not_confirmed', 'touched_more', 'more_on_same_elements', 'rooms_outdated', 'no_way_back', 'not_as_asked'] as const
export const differenceSchema = z.object({
  code: z.enum(DIFFERENCES),
  count: z.number().int().min(1).optional(),
  type: z.string().max(60).nullable().optional(),
  /** As the program names them; the card has the words. */
  fields: z.array(z.string()).optional(),
})
export type Difference = z.infer<typeof differenceSchema>

export const TAKEN_BACK = ['by_mode', 'by_person'] as const
export type TakenBack = (typeof TAKEN_BACK)[number]

export type EstablishedFacts = Readonly<Record<string, string | number | boolean | null>>

export interface StoredCall {
  operation: string
  input: { params?: Record<string, string>; query?: Record<string, unknown>; body?: unknown }
}

/** The audit of one decision: what the code established about the call, and what became of it. */
export interface DecisionFacts {
  asks: readonly AskReason[]
  facts?: EstablishedFacts
  measured?: Measured
  differs?: readonly Difference[]
  made?: string | null
  wayBack?: StoredCall
  takenBack?: TakenBack
}

export const proposalDecisionSchema = z.object({
  through: z.enum(DECISION_SOURCES).nullable(),
  running: z.boolean(),
  asks: z.array(askReasonSchema),
  measured: z.enum(MEASURED).nullable(),
  differs: z.array(differenceSchema),
  takenBack: z.enum(TAKEN_BACK).nullable(),
  canTakeBack: z.boolean(),
})
export type ProposalDecision = z.infer<typeof proposalDecisionSchema>

export const workModeRequestSchema = z.strictObject({
  mode: z.enum(WORK_MODES).describe('`ask`: every change waits for the person’s yes. `report`: what is safe and can be taken back is done and told; the rest still waits.'),
})
export const workModeViewSchema = z.object({
  mode: z.enum(WORK_MODES).describe('What is in force now: always `ask` where the office has everything asked.'),
  allowed: z.boolean().describe('False where the office has everything asked.'),
})
export type WorkModeView = z.infer<typeof workModeViewSchema>

export const workModeOfficeSchema = z.object({ on: z.boolean() })
