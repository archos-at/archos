import { z } from 'zod'
import { photoIdsSchema } from '@/lib/annotation-photos/wire'
import { PERSON_KINDS } from './item-facts'
import { passageSchema } from './passage-wire'
import { content, markMentionsSchema, MAX_ANNOTATION_BODY, REPLY_TAKEN_UP_REASON, unit } from './types'

export const ANSWER_REFUSAL = {
  noPlace: 'no_place',
  noText: 'no_text',
  versionChanged: 'version_changed',
  alreadySet: 'already_set',
} as const
export type AnswerRefusal = (typeof ANSWER_REFUSAL)[keyof typeof ANSWER_REFUSAL]

/** The 409s the card that sent them explains, so the review shows no conflict notice for them. */
export const CONFLICTS_SAID_IN_PLACE: ReadonlySet<string | null> = new Set([
  REPLY_TAKEN_UP_REASON,
  ANSWER_REFUSAL.versionChanged,
  ANSWER_REFUSAL.alreadySet,
])

export const answerPlaceSchema = z
  .object({
    page: z.number().int().min(1).max(100_000).describe('The page, from 1.'),
    shape: z.enum(['point', 'region']).describe('A point, or a region with w and h.'),
    x: unit.describe('Left edge or the point, as a share of the page width.'),
    y: unit.describe('Top edge or the point, as a share of the page height.'),
    w: unit.nullable().describe('The region’s width as a share of the page; null for a point.'),
    h: unit.nullable().describe('The region’s height as a share of the page; null for a point.'),
  })
  .strict()
export type AnswerPlace = z.infer<typeof answerPlaceSchema>

export const answerAnnotationQuerySchema = z
  .object({
    documentId: z.guid().describe('The document to set the answer on, from document-list or the answer’s sources.'),
  })
  .strict()

export const answerAnnotationRequestSchema = z
  .object({
    documentId: z.guid().describe('The document to set the answer on, from document-list or the answer’s sources.'),
    body: z
      .string()
      .trim()
      .min(1)
      .max(MAX_ANNOTATION_BODY)
      .optional()
      .describe('The annotation’s text as the person edited it. Omit to set the draft’s: the answer’s point and its sources.'),
    versionId: z
      .guid()
      .optional()
      .describe('The document version on screen, from the draft. A newer one since is refused with version_changed, except for a passage of a page.'),
    place: answerPlaceSchema
      .optional()
      .describe('Where on the page to set it. Omit for the draft’s place.'),
    passage: passageSchema
      .optional()
      .describe('On a text file (Markdown, CSV, plain text), in place of `place`: the words of it the answer is about.'),
    kind: z
      .enum(PERSON_KINDS)
      .optional()
      .describe('Omit for defect, the kind every new annotation gets.'),
    mentions: markMentionsSchema.optional().describe('The people the text @mentions, who are told.'),
    title: content.title.describe('A short title above the text.'),
    assigneeUserId: content.assigneeUserId.describe('Who is to answer it: `me`, or a user id from people-list `of: project-members`.'),
    dueOn: content.dueOn.describe('By when, as YYYY-MM-DD.'),
    photoIds: photoIdsSchema.optional().describe('Photos the person added to the draft.'),
  })
  .strict()
export type AnswerAnnotationRequest = z.infer<typeof answerAnnotationRequestSchema>
export type AnswerAnnotationSent = z.input<typeof answerAnnotationRequestSchema>

export const answerAnnotationDraftSchema = z.object({
  draft: z.object({
    documentId: z.string(),
    versionId: z.string().nullable(),
    body: z.string(),
    place: answerPlaceSchema.nullable(),
    canSet: z.boolean(),
    alreadySet: z.object({ id: z.string(), number: z.number() }).nullable(),
  }),
})
export type AnswerAnnotationDraftView = z.infer<typeof answerAnnotationDraftSchema>['draft']
