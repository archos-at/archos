import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'
import { calendarDaySchema } from '@/lib/calendar-day'
import { MEMORY_TOPIC_MAX_LENGTH, memoryTopicField } from '@/lib/memory-topics/wire'
import {
  DECISION_ACTS,
  DECISION_ANSWERS,
  DECISION_BASES,
  DECISION_SOURCES,
  DECISION_STANDINGS,
  MAX_ANSWERS_AT_ONCE,
  MAX_DECIDER_NAME,
  MAX_DECISION_PART,
  MAX_DECISION_REASON,
  MAX_DECISION_SOURCE,
  MAX_DECISION_STATEMENT,
  MAX_REPLACED_AT_ONCE,
} from './vocabulary'

export {
  DECISION_REFUSAL,
  MAX_DECIDER_NAME,
  MAX_DECISION_PART,
  MAX_DECISION_REASON,
  MAX_DECISION_SOURCE,
  MAX_DECISION_STATEMENT,
  type DecisionAct,
  type DecisionAnswer,
  type DecisionBasis,
  type DecisionSource,
  type DecisionStanding,
  type DecisionStatus,
} from './vocabulary'
export const MAX_DECISION_TOPIC = MEMORY_TOPIC_MAX_LENGTH

const sentence = z.string().trim().min(1).max(MAX_DECISION_STATEMENT)
const reason = z.string().trim().min(1).max(MAX_DECISION_REASON).nullable()
const revision = z.number().int().min(1).describe('The `revision` last read. Another one now is refused with 409 decision-moved-on.')
const teamStatement = sentence
  .nullable()
  .describe('With `internal`: what everyone else in the project reads in its place. Null leaves them a hint whom to ask.')

const decider = {
  decidedByUserId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .nullable()
    .optional()
    .describe('The colleague who decided: `me`, or a user id from people-list `of: issue-assignees`. That colleague is asked to confirm.'),
  decidedByName: z
    .string()
    .trim()
    .min(1)
    .max(MAX_DECIDER_NAME)
    .nullable()
    .optional()
    .describe('Who decided when they have no account here, such as the client or the structural engineer. The project lead is asked to confirm.'),
  decidedOn: calendarDaySchema.nullable().optional().describe('The day it was decided. Leave it out when nobody said.'),
  basis: z
    .enum(DECISION_BASES)
    .nullable()
    .optional()
    .describe('For somebody without an account: `in_writing` when they wrote it themselves, `by_word` when somebody heard it.'),
}

const oneDecider = (value: { decidedByUserId?: string | null; decidedByName?: string | null }) => !value.decidedByUserId || !value.decidedByName
/** How it is known is asked only of somebody who cannot answer here themselves. */
const basisFits = (value: { decidedByUserId?: string | null; basis?: string | null }) => !value.decidedByUserId || !value.basis
const BASIS_FITS = '`basis` goes with somebody without an account, not with `decidedByUserId`.'
const ONE_DECIDER = 'Name who decided once: `decidedByUserId` or `decidedByName`.'

const replacedSchema = z
  .object({
    decisionId: z.guid(),
    onlyFor: z
      .string()
      .trim()
      .min(1)
      .max(MAX_DECISION_PART)
      .nullable()
      .optional()
      .describe('The part it replaces the earlier one for, such as "Haus B". The earlier one then goes on holding for the rest.'),
  })
  .strict()
const replaces = z
  .array(replacedSchema)
  .max(MAX_REPLACED_AT_ONCE)
  .refine((all) => new Set(all.map((one) => one.decisionId.toLowerCase())).size === all.length, 'Name each earlier decision once.')
  .describe('Earlier decisions it takes the place of. Only where a person said so, never because two sentences look alike.')

export const recordDecisionSchema = z
  .object({
    newDecisionId: z.guid().optional().describe('A fresh UUID for the decision to be made, so that sending the same request twice records it once.'),
    statement: sentence.describe('What was decided, or the question still open, in one sentence and in the person’s words. A leaning is an open question.'),
    open: z.boolean().optional().describe('True for a question nobody has decided yet.'),
    topic: memoryTopicField.optional(),
    ...decider,
    reason: reason.optional().describe('Why, only where somebody said it.'),
    source: z
      .object({
        label: z.string().trim().min(1).max(MAX_DECISION_SOURCE).optional().describe('Where it was said, such as "Telefonat mit dem Bauherrn".'),
        quote: sentence
          .optional()
          .describe('The exact sentence it was found in. Send it for every decision you found yourself: it is then never confirmed on recording.'),
        documentId: z.guid().optional().describe('The document it stands in.'),
      })
      .strict()
      .refine((value) => value.label !== undefined || value.quote !== undefined || value.documentId !== undefined, 'Say where: a label, a quote or a document.')
      .optional(),
    internal: z
      .boolean()
      .optional()
      .describe('True: only the people it names read it, and whoever may open the restricted folder its source document lies in. Must be said, true or false, when the source document lies in a restricted folder.'),
    teamStatement: teamStatement.optional(),
    replaces: replaces.optional(),
  })
  .strict()
  .refine(oneDecider, ONE_DECIDER)
  .refine(basisFits, BASIS_FITS)
  .refine((value) => !value.teamStatement || value.internal === true, '`teamStatement` goes with `internal: true`.')
export type RecordDecisionRequest = z.infer<typeof recordDecisionSchema>

export const correctDecisionSchema = z
  .object({
    revision,
    statement: sentence.optional().describe('A slip, not a change of mind: a changed decision is a new one that replaces this.'),
    topic: memoryTopicField.optional(),
    reason: reason.optional(),
    decidedOn: decider.decidedOn,
    basis: decider.basis,
    teamStatement: teamStatement.optional(),
  })
  .strict()
  .refine(({ revision: _read, ...changes }) => Object.values(changes).some((value) => value !== undefined), 'Say what to correct.')
export type CorrectDecisionRequest = z.infer<typeof correctDecisionSchema>

export const decideQuestionSchema = z
  .object({ revision, statement: sentence.describe('What was decided. The question stays on record.'), ...decider, reason: reason.optional() })
  .strict()
  .refine(oneDecider, ONE_DECIDER)
  .refine(basisFits, BASIS_FITS)
export type DecideQuestionRequest = z.infer<typeof decideQuestionSchema>

export const setReplacedSchema = z.object({ revision, replaces }).strict()
export type SetReplacedRequest = z.infer<typeof setReplacedSchema>

export const answerDecisionsSchema = z
  .object({
    answers: z
      .array(
        z
          .object({
            decisionId: z.guid(),
            revision,
            answer: z
              .enum(DECISION_ANSWERS)
              .describe('`yes`: it was decided so. `someone_else`: another person decided, who is then asked. `no`: nobody decided that. An answer to an open question opens the question again, anything else leaves the log.'),
            statement: sentence.optional().describe('With `yes`: the wording as it was decided, where it differs.'),
            ...decider,
          })
          .strict()
          .refine(oneDecider, ONE_DECIDER)
  .refine(basisFits, BASIS_FITS)
          .refine((value) => value.answer === 'someone_else' || !(value.decidedByUserId || value.decidedByName), 'Who decided it goes with `someone_else`.')
          .refine(
            ({ decisionId: _id, revision: _read, answer, ...rest }) => answer !== 'no' || Object.values(rest).every((value) => value === undefined),
            '`no` takes nothing beside it.'
          )
          .refine((value) => value.answer !== 'someone_else' || Boolean(value.decidedByUserId || value.decidedByName), 'Say who decided it.')
      )
      .min(1)
      .max(MAX_ANSWERS_AT_ONCE),
  })
  .strict()
export type AnswerDecisionsRequest = z.infer<typeof answerDecisionsSchema>
export type DecisionAnswerRequest = AnswerDecisionsRequest['answers'][number]

export const listDecisionsQuerySchema = z.object({
  standing: z.enum(DECISION_STANDINGS).optional().describe('Only these: `confirmed` holds now, `unconfirmed` waits for one person, `open` is undecided, `replaced` and `not_decided` are history.'),
  topic: z.string().max(200).optional().describe('Only this topic, as `topics` of the answer names it.'),
  waitingForMe: z.enum(['true']).optional().describe('Only what the person has to confirm.'),
  ...pageQueryShape,
})
export type ListDecisionsQuery = z.infer<typeof listDecisionsQuerySchema>

export const linkedDecisionSchema = z.object({
  /** Null where this reader may not read that decision. */
  decisionId: z.string().nullable(),
  number: z.number().nullable(),
  statement: z.string().nullable(),
  onlyFor: z.string().nullable(),
  confirmed: z.boolean(),
})
export type LinkedDecision = z.infer<typeof linkedDecisionSchema>

export const decisionViewSchema = z.object({
  id: z.string(),
  number: z.number(),
  statement: z.string(),
  question: z.string().nullable(),
  topic: z.string().nullable(),
  standing: z.enum(DECISION_STANDINGS),
  decidedByUserId: z.string().nullable(),
  decidedByName: z.string().nullable(),
  decidedOn: z.string().nullable(),
  basis: z.enum(DECISION_BASES).nullable(),
  reason: z.string().nullable(),
  askedUserId: z.string().nullable(),
  askedName: z.string().nullable(),
  confirmedByUserId: z.string().nullable(),
  confirmedByName: z.string().nullable(),
  confirmedAt: z.string().nullable(),
  internal: z.boolean(),
  teamStatement: z.string().nullable(),
  replaces: z.array(linkedDecisionSchema),
  replacedBy: z.array(linkedDecisionSchema),
  revision: z.number(),
  createdByName: z.string().nullable(),
  byAgent: z.boolean(),
  createdAt: z.string(),
  may: z.object({ answer: z.boolean(), withdraw: z.boolean(), correct: z.boolean(), sort: z.boolean(), decide: z.boolean(), replace: z.boolean() }),
  waitsForMe: z.boolean(),
})
export type DecisionView = z.infer<typeof decisionViewSchema>

/** A decision as the card of a change to it shows it. */
export const namedDecisionSchema = decisionViewSchema.pick({
  id: true, number: true, statement: true, question: true, standing: true, topic: true, reason: true, decidedByName: true, decidedOn: true, basis: true,
  teamStatement: true, replaces: true, revision: true,
})
export type NamedDecision = z.infer<typeof namedDecisionSchema>

/** What somebody who may not read an internal decision is told of it. */
export const decisionHintSchema = z.object({ topic: z.string().nullable(), teamStatement: z.string().nullable(), askName: z.string().nullable() })
export type DecisionHint = z.infer<typeof decisionHintSchema>

export const decisionListSchema = z.object({
  decisions: z.array(decisionViewSchema),
  nextCursor: z.string().nullable(),
  hints: z.array(decisionHintSchema),
  topics: z.array(z.string()),
  mayRecord: z.boolean(),
  /** The reader leads the project: what somebody without an account decided holds as soon as they record it. */
  leads: z.boolean(),
})
export type DecisionList = z.infer<typeof decisionListSchema>

export const decisionDetailSchema = z.object({
  decision: decisionViewSchema,
  sources: z.array(
    z.object({
      label: z.string().nullable(),
      quote: z.string().nullable(),
      documentName: z.string().nullable(),
      /** Set only while this reader may open the document. */
      documentId: z.string().nullable(),
      /** Why the words are missing: the reader may not open the document, or it is gone. */
      withheld: z.enum(['no-access', 'deleted']).nullable(),
    })
  ),
  history: z.array(
    z.object({
      act: z.enum(DECISION_ACTS),
      byName: z.string().nullable(),
      byAgent: z.boolean(),
      /** `elicitation`: the person said yes to an agent outside, not here. */
      source: z.enum(DECISION_SOURCES),
      at: z.string(),
      before: z.record(z.string(), z.string().nullable()),
      /** For `replaces_set`: what it replaced until then. */
      replacedBefore: z.array(linkedDecisionSchema),
    })
  ),
})
export type DecisionDetail = z.infer<typeof decisionDetailSchema>

export const answeredDecisionsSchema = z.object({
  answered: z.array(
    z.object({
      decisionId: z.string(),
      /** Null when refused, and after passing on an internal decision that no longer names this person. */
      decision: decisionViewSchema.nullable(),
      refused: z.string().nullable(),
    })
  ),
})
export type AnsweredDecisions = z.infer<typeof answeredDecisionsSchema>

export const DECISION_PARAM = 'decision'
export const decisionsHref = (projectId: string): string => `/app/projects/${encodeURIComponent(projectId)}/files/decisions`
/** Only what waits for the reader, to be answered one after the other. */
export const DECISIONS_WAITING_PARAM = 'waiting'
export const decisionsWaitingHref = (projectId: string): string => `${decisionsHref(projectId)}?${DECISIONS_WAITING_PARAM}=me`
export const decisionHref = (projectId: string, decisionId: string): string =>
  `${decisionsHref(projectId)}?${DECISION_PARAM}=${encodeURIComponent(decisionId)}`
