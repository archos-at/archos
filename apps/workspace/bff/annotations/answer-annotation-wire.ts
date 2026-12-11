import { z } from 'zod'
import { PERSON_KINDS } from './item-facts'
import { markMentionsSchema, MAX_ANNOTATION_BODY, unit } from './types'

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
      .describe('The document version on screen, from the draft. A newer one since is refused with version_changed.'),
    place: answerPlaceSchema
      .optional()
      .describe('Where on the page to set it. Omit for the draft’s place.'),
    kind: z
      .enum(PERSON_KINDS)
      .optional()
      .describe('Omit for defect, the kind every new annotation gets.'),
    mentions: markMentionsSchema.optional().describe('The people the text @mentions, who are told.'),
  })
  .strict()
export type AnswerAnnotationRequest = z.infer<typeof answerAnnotationRequestSchema>
