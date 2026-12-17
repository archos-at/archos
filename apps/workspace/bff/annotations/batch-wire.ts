import { z } from 'zod'
import { checkFinding, findingFields, FINDING_STATES } from './finding'
import { PIN_SHAPES } from './measure-shapes'
import { notRaisedViewSchema } from './set-aside-wire'
import { agentMarkFields, annotationViewSchema, checkPlace, content, markedPassageSchema, MAX_ANNOTATION_BASIS, placeFields, unit } from './types'

export const MAX_ANNOTATIONS_PER_BATCH = 200

const batchMarkSchema = z
  .object({
    page: placeFields.page,
    shape: z.enum(PIN_SHAPES),
    x: unit,
    y: unit,
    w: unit.optional(),
    h: unit.optional(),
    kind: content.kind,
    body: content.body,
    basis: z.string().trim().min(1).max(MAX_ANNOTATION_BASIS).optional(),
    finding: z.enum(FINDING_STATES).optional(),
    subject: findingFields.subject,
    passage: markedPassageSchema,
  })
  .strict()
  .superRefine(checkPlace)
  .superRefine(checkFinding)

export type AnnotationBatchMark = z.input<typeof batchMarkSchema>

export const createAnnotationBatchRequestSchema = z
  .object({
    annotations: z.array(batchMarkSchema).min(1).max(MAX_ANNOTATIONS_PER_BATCH),
    findingGroupId: findingFields.findingGroupId,
    ...agentMarkFields,
  })
  .strict()
  .refine(({ link, findingGroupId }) => !(link && findingGroupId), 'a link or a group, not both')
  .superRefine(({ annotations, findingGroupId, link }, context) => {
    if (!findingGroupId && !link) return
    annotations.forEach((mark, index) => {
      if (!mark.finding) {
        context.addIssue({ code: 'custom', path: ['annotations', index], message: 'a shared group goes with a finding on every annotation' })
      }
    })
  })
export type CreateAnnotationBatchRequest = z.input<typeof createAnnotationBatchRequestSchema>

export const annotationBatchResponseSchema = z.object({
  annotations: z.array(annotationViewSchema),
  notRaised: z.array(notRaisedViewSchema).optional(),
})
export type AnnotationBatchResponse = z.infer<typeof annotationBatchResponseSchema>
