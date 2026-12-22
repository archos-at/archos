import { z } from 'zod'

export const WORK_MODES = ['ask', 'report'] as const
export type WorkMode = (typeof WORK_MODES)[number]

export const DECISION_SOURCES = ['person', 'mode'] as const
export type DecisionSource = (typeof DECISION_SOURCES)[number]

/** What kind of work always asks, whatever this one call looks like. */
export const ASK_KINDS = [
  'deletes_for_good',
  'puts_away',
  'sends_out',
  'tells_others',
  'changes_access',
  'changes_for_office',
  'decides_in_your_name',
  'starts_work',
  'adds_content',
  'rewrites_content',
  'takes_back',
] as const
export type AskKind = (typeof ASK_KINDS)[number]

/** What about this one call made it ask, although its kind may run without. */
export const ASK_FACTS = [
  'deletes_elements',
  'not_rehearsed',
  'overwrites_formulas',
  'stays_in_project',
  'back_only_partly',
  'no_way_back',
  'outdated',
  'comes_back',
  'changes_readers',
  'renames_on_clash',
  'missed_before',
  'back_to_asking',
  'could_not_run',
  'not_established',
] as const
export type AskFact = (typeof ASK_FACTS)[number]

export const askReasonSchema = z.object({
  code: z.enum([...ASK_KINDS, ...ASK_FACTS]),
  count: z.number().int().min(1).optional(),
  type: z.string().max(60).nullable().optional(),
  names: z.array(z.string().max(200)).max(5).optional(),
})
export type AskReason = z.infer<typeof askReasonSchema>

export const MEASURED = ['as_announced', 'otherwise', 'unknown', 'nothing_changed'] as const
export type Measured = (typeof MEASURED)[number]

export const DIFFERENCES = ['not_confirmed', 'touched_more', 'no_way_back', 'not_as_asked'] as const
export const differenceSchema = z.object({
  code: z.enum(DIFFERENCES),
  count: z.number().int().min(1).optional(),
  type: z.string().max(60).nullable().optional(),
})
export type Difference = z.infer<typeof differenceSchema>

export const TAKEN_BACK = ['by_mode', 'by_person', 'failed'] as const
export type TakenBack = (typeof TAKEN_BACK)[number]

export type EstablishedFacts = Readonly<Record<string, string | number | boolean | null>>

export interface StoredCall {
  operation: string
  input: { params?: Record<string, string>; query?: Record<string, unknown>; body?: unknown }
}

/** The audit of one decision: what the code established about the call, and what became of it. */
export interface DecisionFacts {
  asks: AskReason[]
  facts?: EstablishedFacts
  measured?: Measured
  differs?: Difference[]
  takenBack?: TakenBack
  wayBack?: StoredCall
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
export const workModeQuerySchema = z.object({
  conversationId: z.string().min(1).max(128).optional().describe('Also says whether this conversation went back to asking.'),
})
export const workModeViewSchema = z.object({
  mode: z.enum(WORK_MODES),
  allowed: z.boolean().describe('False where the office has everything asked.'),
  backToAsking: z.boolean().describe('The conversation asks again, because results came out otherwise than announced.'),
})
export type WorkModeView = z.infer<typeof workModeViewSchema>

export const workModeOfficeSchema = z.object({ on: z.boolean() })
