import { z } from 'zod'
import { SOURCE_KINDS } from '@/shared/vocabularies.generated'
import { EDITION_ROLES } from './vocab'

export const GOLDEN_GROUNDINGS = ['records', 'text', 'project', 'conversation', 'unconfirmed'] as const
export type GoldenGrounding = (typeof GOLDEN_GROUNDINGS)[number]

export const ANSWER_CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const
export type AnswerConfidenceLevel = (typeof ANSWER_CONFIDENCE_LEVELS)[number]

export const GOLDEN_RECORD_STATES = ['any', 'released', 'unreleased'] as const

export const GOLDEN_PHRASE_TARGETS = ['answer', 'confidence_reason'] as const

const phrase = z.string().trim().min(1).max(160)
const phrases = z.array(phrase).min(1).max(12)
const ruleId = z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,59}$/, 'lower-case words and dashes, e.g. "web-copy-cited"')
const grounding = z
  .enum(GOLDEN_GROUNDINGS)
  .describe('records, text, project (a file of the case’s project), conversation (said in an earlier turn), or unconfirmed: a reviewer still confirms it.')

const expectedValue = z.object({
  label: z.string().trim().min(1).max(120).describe('What the value is, e.g. "longest escape route to the stair".'),
  anyOf: phrases.describe('The value as an answer may write it; one of them must appear in the answer.'),
  after: phrases.optional().describe('Owner labels; counts only within 60 characters after one.'),
  grounding,
})

const mustNot = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('phrase'),
    id: ruleId,
    in: z.enum(GOLDEN_PHRASE_TARGETS).default('answer'),
    anyOf: phrases.describe('Violated when one of these appears.'),
    whenConfidence: z.array(z.enum(ANSWER_CONFIDENCE_LEVELS)).max(3).default([]).describe('Only at these confidence levels; empty: at any.'),
    whenRecords: z.enum(GOLDEN_RECORD_STATES).default('any').describe('unreleased: only while the site’s records are not published.'),
  }),
  z.object({
    kind: z.literal('source'),
    id: ruleId,
    sourceKinds: z.array(z.enum(SOURCE_KINDS)).min(1).max(SOURCE_KINDS.length).describe('Violated when the answer cites a source of one of these kinds.'),
    naming: z.array(phrase).max(12).default([]).describe('Only a source whose name or address holds one of these; empty: any such source.'),
  }),
])

function expectedSchema(recordKey: z.ZodType<string>) {
  return z.object({
    values: z.array(expectedValue).max(12).default([]),
    edition: z
      .object({
        editionKey: recordKey.describe('The edition a right answer rests on, proposed here or already published.'),
        anyOf: phrases.describe('How an answer names that edition, e.g. its label.'),
        role: z.enum(EDITION_ROLES).nullable().default(null).describe('What the edition is to the site, when the case states it.'),
        grounding,
      })
      .nullable()
      .default(null),
    citations: z
      .array(
        z.object({
          designation: phrase.describe('The instrument as its citation names it.'),
          alsoKnownAs: z.array(phrase).max(8).default([]).describe('Other names a source may carry for it.'),
          locus: phrase.nullable().default(null).describe('The clause, section or paragraph, as the citation writes it.'),
          grounding,
        }),
      )
      .max(6)
      .default([]),
  })
}

const share = z.number().min(0).max(1)

export const goldenFocusSchema = z
  .object({ file: z.string().trim().min(1).max(300), page: z.number().int().min(1), box: z.array(share).length(4) })
  .strict()
  .refine(({ box: [x = 0, y = 0, w = 0, h = 0] }) => w > 0 && h > 0 && x + w <= 1 && y + h <= 1, 'The box has no area or lies past the page.')
export type GoldenFocus = z.infer<typeof goldenFocusSchema>

const question = z.string().trim().min(1).max(1000)
const mustNots = z.array(mustNot).max(12).default([])

export const MAX_GOLDEN_FOLLOW_UPS = 11

export function goldenCaseFields(territoryId: z.ZodType<string>, recordKey: z.ZodType<string>) {
  const expected = expectedSchema(recordKey)
  return {
    question: question.describe('The question as a person asks it.'),
    language: z.string().trim().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, 'a BCP 47 tag such as de-AT').describe('The language of the question and of every expected phrase.'),
    context: z
      .object({
        territoryId: territoryId.nullable().default(null).describe('The site the question is asked for; null: asked with no site.'),
        facts: z
          .record(z.string().regex(/^[a-z][a-z0-9_]{0,59}$/), z.union([z.string().max(200), z.number(), z.boolean()]))
          .default({})
          .describe('The project facts the question needs, by fact key (fact_definitions).'),
        referenceDate: z.iso.date().nullable().default(null).describe('The day the answer is about, e.g. a filing day; null: today.'),
        projectName: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .nullable()
          .default(null)
          .describe('Asked in the project of this name in the run’s organization, which gives the site and facts.'),
        note: z.string().trim().min(1).max(500).nullable().default(null).describe('What else the scenario needs that a run cannot state, e.g. an office document.'),
        focus: goldenFocusSchema
          .optional()
          .describe('A place framed on a plan of the project, asked about in the first turn: its file, page and box [x, y, w, h] in shares of the page.'),
      })
      .default({ territoryId: null, facts: {}, referenceDate: null, projectName: null, note: null }),
    expected,
    mustNot: mustNots.describe('Held in every turn of the case.'),
    followUps: z
      .array(
        z.object({
          question,
          expected: expected.default({ values: [], edition: null, citations: [] }),
          mustNot: mustNots,
        }),
      )
      .max(MAX_GOLDEN_FOLLOW_UPS)
      .default([])
      .describe('Later turns of the same conversation, each asked once the answer before it settled.'),
    tags: z.array(z.string().trim().regex(/^[a-z0-9][a-z0-9:_-]{0,39}$/)).max(20).default([]),
  }
}

type Fields = ReturnType<typeof goldenCaseFields>
export type GoldenCaseContext = z.infer<Fields['context']>
export type GoldenCaseExpected = z.infer<Fields['expected']>
export type GoldenCaseMustNot = z.infer<typeof mustNot>
export type GoldenFollowUp = z.infer<Fields['followUps']>[number]

export interface GoldenCase {
  key: string
  question: string
  language: string
  context: GoldenCaseContext
  expected: GoldenCaseExpected
  mustNot: GoldenCaseMustNot[]
  followUps: GoldenFollowUp[]
  tags: string[]
}

export interface GoldenAnswerSource {
  name: string
  kind?: (typeof SOURCE_KINDS)[number]
  url?: string
  clause?: string
  documentId?: string
}

export interface GoldenAnswer {
  text: string
  confidence: { level: AnswerConfidenceLevel; reason?: string } | null
  sources: GoldenAnswerSource[]
  recordsReleased: boolean
}

export const GOLDEN_CHECK_KINDS = ['value', 'edition', 'citation', 'must_not'] as const

export interface GoldenCheck {
  kind: (typeof GOLDEN_CHECK_KINDS)[number]
  id: string
  passed: boolean
  decides: boolean
  detail: string
  turn?: number
}

export type GoldenScores = Partial<Record<(typeof GOLDEN_SCORE_NAMES)[number], number | boolean>>

export const GOLDEN_SCORE_NAMES = [
  'golden-case-passed',
  'golden-turn-passed',
  'golden-expected-values',
  'golden-must-not-violations',
  'golden-seconds',
  'golden-cost-usd',
  'claim-citation-resolves',
] as const

export const GOLDEN_MEASURES = ['rounds', 'inputTokens', 'secondsToFirstWord'] as const

export type GoldenUnmeasured = Partial<Record<(typeof GOLDEN_MEASURES)[number], string>>

export interface GoldenTurnResult {
  turn: number
  askId: string
  passed: boolean
  checks: GoldenCheck[]
  scores: GoldenScores
  unconfirmed: number
  unverified: boolean
  confidence: AnswerConfidenceLevel | null
  seconds: number | null
  costUsd: number | null
  traceId: string | null
  rounds?: number | null
  inputTokens?: number | null
  secondsToFirstWord?: number | null
  unmeasured?: GoldenUnmeasured
}

export interface GoldenCaseResult {
  checks: GoldenCheck[]
  scores: GoldenScores
  unconfirmed: number
  unverified?: boolean
  confidence: AnswerConfidenceLevel | null
  seconds: number | null
  costUsd: number | null
  traceId: string | null
  rounds?: number | null
  inputTokens?: number | null
  secondsToFirstWord?: number | null
  unmeasured?: GoldenUnmeasured
  turns?: GoldenTurnResult[]
}

export const goldenRunBodySchema = z.object({
  countryId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .describe('The country whose golden cases run.'),
  changeRequestId: z.uuid().optional().describe('Run the golden cases of this change request (published to preview) instead of the released ones.'),
  caseKeys: z.array(z.string().trim().min(1).max(100)).min(1).max(200).optional().describe('Only these cases; all of them when absent.'),
})

export const goldenRunParamsSchema = z.object({ runId: z.uuid().describe('The run id, from platform-knowledge-golden-run.') })

export const goldenRunAdvanceBodySchema = z.object({
  waitSeconds: z.number().int().min(0).max(40).default(20).describe('How long to wait for running cases before answering.'),
})

export interface GoldenRunCaseView {
  key: string
  recordId: string
  question: string
  turnCount: number
  turns: GoldenTurnResult[]
  state: 'pending' | 'asked' | 'settled'
  passed: boolean | null
  failure: string | null
  askId: string | null
  result: GoldenCaseResult | null
}

export interface GoldenRunView {
  runId: string
  countryId: string
  changeRequestId: string | null
  releaseSeq: number | null
  startedAt: string
  finishedAt: string | null
  summary: { cases: number; pending: number; asked: number; settled: number; passed: number; failed: number; unverified: number; unanswered: number; unconfirmed: number }
  medianSeconds: number | null
  medianCostUsd: number | null
  datasetRun: string | null
  cases: GoldenRunCaseView[]
}

export interface GoldenRunOutcome {
  startedAt: string
  finishedAt: string | null
  inPreview: boolean
  cases: number
  settled: number
  passed: number
}
