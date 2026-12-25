import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'
import { calendarDaySchema } from '@/lib/calendar-day'
import {
  DECISION_ACTS,
  DECISION_ANSWERS,
  DECISION_DOCUMENT_KINDS,
  DECISION_DOCUMENT_STATES,
  DECISION_SOURCES,
  DECISION_STANDINGS,
  MAX_ANSWERS_AT_ONCE,
  MAX_ATTACHED_AT_ONCE,
  MAX_DECISION_DOCUMENTS,
  MAX_DECIDER_NAME,
  MAX_DECISION_FOLDER,
  MAX_DECISION_PART,
  MAX_DECISION_REASON,
  MAX_DECISION_SOURCE,
  MAX_DECISION_STATEMENT,
  MAX_REPLACED_AT_ONCE,
} from './vocabulary'

export {
  DECISION_REFUSAL,
  MAX_DECIDER_NAME,
  MAX_DECISION_FOLDER,
  MAX_DECISION_PART,
  MAX_DECISION_REASON,
  MAX_DECISION_SOURCE,
  MAX_DECISION_STATEMENT,
  type DecisionAct,
  type DecisionAnswer,
  type DecisionDocumentKind,
  type DecisionDocumentState,
  type DecisionSource,
  type DecisionStanding,
  type DecisionStatus,
} from './vocabulary'

const oneLine = (value: string): boolean => !/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value)
const ONE_LINE = 'Keep it on one line.'

const sentence = z.string().trim().min(1).max(MAX_DECISION_STATEMENT)
const reason = z.string().trim().min(1).max(MAX_DECISION_REASON).nullable()
const revision = z.number().int().min(1).describe('The `revision` last read. Another one now is refused with 409 decision-moved-on.')
const folderName = z
  .string()
  .trim()
  .min(1)
  .max(MAX_DECISION_FOLDER)
  .refine(oneLine, ONE_LINE)
  .refine((name) => !/[/\\*?[\]{}\p{Cf}]|%[0-9a-f]{2}/iu.test(name) && !/^(\.{1,2}|\d+)$/.test(name), 'A folder’s name holds no slash and none of * ? [ ] { }, and is more than a number.')
const folder = folderName
  .nullable()
  .describe('The folder it lies in, by name, such as "Fenster": one the project already has where one fits, else a new name makes the folder. Null: in none.')

const appliesTo = z
  .string()
  .trim()
  .min(1)
  .max(MAX_DECISION_PART)
  .refine(oneLine, ONE_LINE)
  .nullable()
  .describe('The part of the project it is about, such as "Haus B" or "Dach", in the spelling the project uses. Null or left out: the whole project.')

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
    .refine(oneLine, ONE_LINE)
    .nullable()
    .optional()
    .describe('Who decided when they have no account here, such as the client or the structural engineer. The project lead is asked to confirm.'),
  decidedOn: calendarDaySchema.nullable().optional().describe('The day it was decided. Leave it out when nobody said.'),
}

const attachedDocuments = z
  .array(z.guid())
  .min(1)
  .max(MAX_ATTACHED_AT_ONCE)
  .describe('Documents of this project that lie with the decision, files or pages. They say what it rests on or spell it out; the sentence stands without them.')

const oneDecider = (value: { decidedByUserId?: string | null; decidedByName?: string | null }) => !value.decidedByUserId || !value.decidedByName
const ONE_DECIDER = 'Name who decided once: `decidedByUserId` or `decidedByName`.'

/** Compared with what is stored, so in the one spelling that is stored. */
const decisionId = z.guid().toLowerCase()

const replaces = z
  .array(decisionId)
  .max(MAX_REPLACED_AT_ONCE)
  .refine((all) => new Set(all).size === all.length, 'Name each earlier decision once.')
  .describe('Ids of the earlier decisions it takes the place of. Only where a person said so, never because two sentences look alike. One about a part of the project replaces only one about the same part; beside one that covers more it simply stands.')

export const recordDecisionSchema = z
  .object({
    newDecisionId: z.guid().optional().describe('A fresh UUID for the decision to be made, so that sending the same request twice records it once.'),
    statement: sentence.describe('What was decided, or the question still open, in one sentence and in the person’s words. A leaning is an open question.'),
    open: z.boolean().optional().describe('True for a question nobody has decided yet.'),
    folder: folder.optional(),
    appliesTo: appliesTo.optional(),
    ...decider,
    reason: reason.optional().describe('Why, only where somebody said it.'),
    source: z
      .object({
        label: z.string().trim().min(1).max(MAX_DECISION_SOURCE).refine(oneLine, ONE_LINE).optional().describe('Where it was said, such as "Telefonat mit dem Bauherrn".'),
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
      .describe('True: only the people it names read it: who wrote it down, who decided, who is asked and who confirmed. Must be said, true or false, when a document of it lies in a restricted folder.'),
    replaces: replaces.optional(),
    documentIds: attachedDocuments.optional(),
  })
  .strict()
  .refine(oneDecider, ONE_DECIDER)
export type RecordDecisionRequest = z.infer<typeof recordDecisionSchema>

export const correctDecisionSchema = z
  .object({
    revision,
    statement: sentence.optional().describe('A slip, not a change of mind: a changed decision is a new one that replaces this.'),
    folder: folder.optional(),
    appliesTo: appliesTo.optional(),
    reason: reason.optional(),
    decidedOn: decider.decidedOn,
  })
  .strict()
  .refine(({ revision: _read, ...changes }) => Object.values(changes).some((value) => value !== undefined), 'Say what to correct.')
export type CorrectDecisionRequest = z.infer<typeof correctDecisionSchema>

export const decideQuestionSchema = z
  .object({ revision, statement: sentence.describe('What was decided. The question stays on record.'), ...decider, reason: reason.optional() })
  .strict()
  .refine(oneDecider, ONE_DECIDER)
export type DecideQuestionRequest = z.infer<typeof decideQuestionSchema>

export const setReplacedSchema = z.object({ revision, replaces }).strict()
export type SetReplacedRequest = z.infer<typeof setReplacedSchema>

export const setAttachedSchema = z
  .object({
    revision,
    documentIds: attachedDocuments.optional(),
    takeOff: z
      .array(z.guid())
      .min(1)
      .max(MAX_DECISION_DOCUMENTS)
      .optional()
      .describe('Ids of the decision’s `sources` that no longer lie with it. The history goes on naming them; the document itself stays where it is.'),
  })
  .strict()
  .refine((value) => value.documentIds !== undefined || value.takeOff !== undefined, 'Say what to attach or to take off.')
export type SetAttachedRequest = z.infer<typeof setAttachedSchema>

export const answerDecisionsSchema = z
  .object({
    answers: z
      .array(
        z
          .object({
            decisionId,
            revision,
            answer: z
              .enum(DECISION_ANSWERS)
              .describe('`yes`: it was decided so. `someone_else`: another person decided, who is then asked. `no`: nobody decided that. An answer to an open question opens the question again, anything else leaves the log. `take_back`: a `yes` of theirs was a mistake; it no longer holds and waits again, and what it replaced holds again. Not for a changed mind: that is a new decision.'),
            statement: sentence.optional().describe('With `yes`: the wording as it was decided, where it differs.'),
            replaces: replaces.optional().describe('With `yes`: earlier decisions it takes the place of as well, beside those it names already. Both happen, or neither.'),
            ...decider,
          })
          .strict()
          .refine(oneDecider, ONE_DECIDER)
          .refine((value) => value.answer === 'yes' || value.replaces === undefined, 'What it replaces goes with `yes`.')
          .refine((value) => value.answer === 'someone_else' || !(value.decidedByUserId || value.decidedByName), 'Who decided it goes with `someone_else`.')
          .refine(
            ({ decisionId: _id, revision: _read, answer, ...rest }) => (answer !== 'no' && answer !== 'take_back') || Object.values(rest).every((value) => value === undefined),
            '`no` and `take_back` take nothing beside them.'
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
  folder: z.string().max(200).optional().describe('Only what lies in this folder, by the name `folders` of the answer gives it.'),
  query: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe('Only those that hold every one of these words, in the sentence, question, reason, folder or a decider without an account. Part of a word is enough: `window` finds `windowsill`.'),
  waitingForMe: z.enum(['true']).optional().describe('Only what the person has to confirm.'),
  nearTo: sentence.optional().describe('At most three that hold already for the same matter as this sentence, nearest first. Ask before recording: two values for one thing would both hold. With `folder`, the one it would lie in; every other field is left out.'),
  asFiles: z.enum(['true']).optional().describe('Each one also as the Markdown it reads as, in `file`. Written for this answer and stored nowhere.'),
  ...pageQueryShape,
})
export type ListDecisionsQuery = z.infer<typeof listDecisionsQuerySchema>

export const linkedDecisionSchema = z.object({
  decisionId: z.string().nullable(),
  number: z.number().nullable(),
  statement: z.string().nullable(),
  confirmed: z.boolean(),
})
export type LinkedDecision = z.infer<typeof linkedDecisionSchema>

export const decisionSourceSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  quote: z.string().nullable(),
  documentName: z.string().nullable(),
  documentId: z.string().nullable(),
  kind: z.enum(DECISION_DOCUMENT_KINDS).nullable(),
  state: z.enum(DECISION_DOCUMENT_STATES).nullable(),
  changedAt: z.string().nullable(),
  versionId: z.string().nullable(),
  addedByName: z.string().nullable(),
  addedAt: z.string(),
  mayTakeOff: z.boolean(),
})
export type DecisionSourceView = z.infer<typeof decisionSourceSchema>

export const decisionViewSchema = z.object({
  id: z.string(),
  number: z.number(),
  path: z.string(),
  statement: z.string(),
  question: z.string().nullable(),
  folder: z.string().nullable(),
  appliesTo: z.string().nullable(),
  standing: z.enum(DECISION_STANDINGS),
  decidedByUserId: z.string().nullable(),
  decidedByName: z.string().nullable(),
  decidedOn: z.string().nullable(),
  withoutProof: z.boolean(),
  reason: z.string().nullable(),
  askedUserId: z.string().nullable(),
  askedName: z.string().nullable(),
  confirmedByUserId: z.string().nullable(),
  confirmedByName: z.string().nullable(),
  confirmedAt: z.string().nullable(),
  internal: z.boolean(),
  replaces: z.array(linkedDecisionSchema),
  replacedBy: z.array(linkedDecisionSchema),
  sources: z.array(decisionSourceSchema),
  revision: z.number(),
  createdByName: z.string().nullable(),
  byAgent: z.boolean(),
  createdAt: z.string(),
  questionByName: z.string().nullable(),
  questionAt: z.string().nullable(),
  readByNames: z.array(z.string()).nullable(),
  alongside: z.array(z.object({ decisionId: z.string(), number: z.number(), statement: z.string(), folder: z.string().nullable(), appliesTo: z.string().nullable() })),
  remindedAt: z.string().nullable(),
  promisedFor: z.string().nullable(),
  may: z.object({ remind: z.boolean(), answer: z.boolean(), takeBack: z.boolean(), withdraw: z.boolean(), correct: z.boolean(), sort: z.boolean(), decide: z.boolean(), replace: z.boolean(), attach: z.boolean() }),
  waitsForMe: z.boolean(),
})
export type DecisionView = z.infer<typeof decisionViewSchema>

export const namedDecisionSchema = decisionViewSchema.pick({
  id: true, number: true, statement: true, question: true, standing: true, folder: true, appliesTo: true, reason: true, decidedByName: true, decidedOn: true, withoutProof: true,
  internal: true, readByNames: true, askedName: true, replaces: true, alongside: true, sources: true, revision: true,
})
export type NamedDecision = z.infer<typeof namedDecisionSchema>

export const decisionFolderSchema = z.object({ name: z.string(), holds: z.number(), unconfirmed: z.number(), open: z.number(), replaced: z.number() })
export type DecisionFolder = z.infer<typeof decisionFolderSchema>

export const decisionListSchema = z.object({
  decisions: z.array(decisionViewSchema.extend({ file: z.string().optional() })),
  nextCursor: z.string().nullable(),
  folders: z.array(decisionFolderSchema),
  mayRecord: z.boolean(),
  leads: z.boolean(),
})
export type DecisionList = z.infer<typeof decisionListSchema>

export const decisionDetailSchema = z.object({
  decision: decisionViewSchema,
  history: z.array(
    z.object({
      act: z.enum(DECISION_ACTS),
      byName: z.string().nullable(),
      byAgent: z.boolean(),
      source: z.enum(DECISION_SOURCES),
      at: z.string(),
      before: z.record(z.string(), z.string().nullable()),
      replacedBefore: z.array(linkedDecisionSchema),
      attached: z.array(z.string().nullable()),
      takenOff: z.array(z.string().nullable()),
    })
  ),
})
export type DecisionDetail = z.infer<typeof decisionDetailSchema>

export const answeredDecisionsSchema = z.object({
  answered: z.array(
    z.object({
      decisionId: z.string(),
      decision: decisionViewSchema.nullable(),
      refused: z.string().nullable(),
    })
  ),
})
export type AnsweredDecisions = z.infer<typeof answeredDecisionsSchema>

const nameCounts = z.array(z.object({ name: z.string(), count: z.number() }))
export const decisionFoldersSchema = z.object({
  folders: z.array(decisionFolderSchema),
  officeFolders: nameCounts,
  parts: nameCounts,
})
export type DecisionFolders = z.infer<typeof decisionFoldersSchema>
export const renameDecisionFolderSchema = z
  .object({
    from: z.string().max(200).nullable().describe('The folder as it is called now. Null: everything that lies in none.'),
    to: folderName.nullable().describe('Its new name. Null: its decisions lie in no folder from then on.'),
    join: z.boolean().optional().describe('True to put them into a folder that already has that name. Without it a taken name is refused with 409 folder-exists.'),
  })
  .strict()
  .refine(({ from, to }) => from !== null || to !== null, 'Name the folder.')
export type RenameDecisionFolderRequest = z.infer<typeof renameDecisionFolderSchema>
/** Afterwards nobody can tell what lay where, so an agent never does it alone. */
export const mixesFolders = ({ from, to, join }: Partial<RenameDecisionFolderRequest>): boolean => join === true || from === null || to === null

export const DECISION_PARAM = 'decision'
export const decisionsHref = (projectId: string): string => `/app/projects/${encodeURIComponent(projectId)}/files/decisions`
/** The readable address: the number decides, the folder is for whoever reads it. */
export const decisionHref = (projectId: string, { folder, number }: { folder: string | null; number: number }): string =>
  [decisionsHref(projectId), ...(folder === null ? [] : [encodeURIComponent(folder)]), number].join('/')
export const decisionIdHref = (projectId: string, decisionId: string): string => `${decisionsHref(projectId)}?${DECISION_PARAM}=${encodeURIComponent(decisionId)}`
export const DECISIONS_WAITING_PARAM = 'waiting'
export const decisionsWaitingHref = (projectId: string): string => `${decisionsHref(projectId)}?${DECISIONS_WAITING_PARAM}=me`
