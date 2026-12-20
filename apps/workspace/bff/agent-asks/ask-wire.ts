import { z } from 'zod'
import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'
import { conversationIdSchema } from '@/lib/session-documents/conversation-id'
import { PRODUCT_NAME } from '@/lib/brand'
import { pagePointSchema, spansAnArea } from '@/lib/annotations/measure-shapes'
import type { SOURCE_KINDS } from '@/shared/vocabularies.generated'

type SourceKind = (typeof SOURCE_KINDS)[number]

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

export const AGENT_ASK_OPERATIONS = ['agent-ask-create', 'agent-ask-get', 'agent-ask-cancel'] as const

export const isAgentAskOperation = (name: string): boolean =>
  (AGENT_ASK_OPERATIONS as readonly string[]).includes(name)

export const MAX_QUESTION_CHARS = 8_000

export const ASK_WAIT_SECONDS = 40

export const CHAT_TURN_DEADLINE_SECONDS = 2_700

const OUTCOME_NOTICE_GRACE_SECONDS = 120

export const DEFAULT_ASK_MAX_SECONDS = CHAT_TURN_DEADLINE_SECONDS + OUTCOME_NOTICE_GRACE_SECONDS

export const MAX_OUTLINE_POINTS = 64

export const askRegionSchema = z
  .object({
    page: z.number().int().min(1).describe('The page, from 1.'),
    points: z
      .array(pagePointSchema)
      .min(3)
      .max(MAX_OUTLINE_POINTS)
      .refine(spansAnArea, 'The outline has no area: its points lie on one line.')
      .describe(
        'The place as an outline: [x, y] shares of the page from 0 to 1, origin top left, in drawing order. ' +
          'A box is its four corners.',
      ),
  })
  .strict()

export const askElementSchema = z
  .object({
    globalId: z
      .string()
      .regex(/^[0-9A-Za-z_$]{22}$/, 'An IFC GlobalId has 22 characters.')
      .describe('Its IFC GlobalId, from bim-model-query or an earlier answer.'),
  })
  .strict()

export const askPassageSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .describe('The passage, word for word as the document has it, at most 2000 characters.'),
  })
  .strict()

export const askFocusSchema = z
  .object({
    documentId: z.guid().describe('The document the question is about, from document-list or workspace-search.'),
    region: askRegionSchema
      .optional()
      .describe(
        'A place on one of its pages: the answer looks at that place cropped from the page first, and is about ' +
          'what lies within it. Omit to ask about the whole document.',
      ),
    element: askElementSchema
      .optional()
      .describe(
        'An element of the document when it is an IFC model: the answer reads that element from the model first ' +
          'and is about it. Not with region.',
      ),
    passage: askPassageSchema
      .optional()
      .describe(
        'A passage of the document when it is a text file (Markdown, CSV, plain text): the answer is about that ' +
          'passage. Not with region or element.',
      ),
  })
  .strict()
  .refine(
    (focus) => [focus.region, focus.element, focus.passage].filter(Boolean).length <= 1,
    'Name one place: a region on a page, an element of a model or a passage of a text, not two.',
  )
export type AskFocus = z.infer<typeof askFocusSchema>

export const createAskSchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(1)
      .max(MAX_QUESTION_CHARS)
      .describe('The question or request for ' + PRODUCT_NAME + ', in the words the person would use, German or English.'),
    projectId: z
      .string()
      .guid()
      .optional()
      .describe('The project ' + PRODUCT_NAME + ' should answer in, from project-list. Omit for the office as a whole.'),
    personal: z
      .boolean()
      .optional()
      .describe(
        'Where a new conversation without a project starts: on the person’s personal side (default), where they find it ' +
          'in the app and the answer may draw on their own shelf, or with false on no side, listed nowhere. ' +
          'Ignored with a projectId or a conversationId.',
      ),
    conversationId: conversationIdSchema
      .optional()
      .describe(
        'Continue an earlier ask: its conversationId, from agent-ask `act: ask` or agent-ask-get. ' +
          PRODUCT_NAME + ' then sees the earlier questions and answers. Omit to start a new conversation.',
      ),
    focus: askFocusSchema
      .optional()
      .describe(
        'The document, and a place on it, the question is about. Without projectId or conversationId the ask ' +
          'runs in the document’s project.',
      ),
    waitSeconds: z
      .number()
      .int()
      .min(0)
      .max(ASK_WAIT_SECONDS)
      .optional()
      .describe(
        `How long to wait for the answer before returning (default and most ${ASK_WAIT_SECONDS}); 0 returns the ` +
          'ask at once, and agent-ask-get reads it later.',
      ),
  })
  .strict()
export type CreateAskRequest = z.infer<typeof createAskSchema>

export const askParamsSchema = z.object({
  id: z.guid().describe('The ask id, from agent-ask `act: ask`.'),
})

export const getAskQuerySchema = z
  .object({
    waitSeconds: z.coerce
      .number()
      .int()
      .min(0)
      .max(ASK_WAIT_SECONDS)
      .optional()
      .describe(`How long to wait for the answer before returning, at most ${ASK_WAIT_SECONDS} s (the default); 0 reads the ask as it is now.`),
  })
  .strict()
export type GetAskQuery = z.infer<typeof getAskQuerySchema>

export interface AskDocument {
  documentId: string
  versionId: string
  name: string
  projectId: string | null
  contentType: string | null
}

export interface AskSource {
  documentId: string
  name: string
  page?: number
  clause?: string
  kind: SourceKind
  url: string
  citation: string
  binding?: string
}

export interface AskConfidence {
  level: 'low' | 'medium' | 'high'
  reason?: string
  cappedReason?: string
  lookupFoundNothing?: true
}

export interface AskAnswerEvidence {
  sources?: AskSource[]
  confidence?: AskConfidence
  confidencePending?: true
}

export interface AskView {
  id: string
  conversationId: string
  projectId: string | null
  state: AskState
  question: string | null
  reason: string | null
  answer: ({ messageId: string; text: string } & AskAnswerEvidence) | null
  documents: AskDocument[]
  createdAt: string
  updatedAt: string
  endedAt: string | null
  pollAfterSeconds: number | null
}
