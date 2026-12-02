import { z } from 'zod'
import { checkFinding, findingFields } from './finding'
import { PIN_SHAPES } from './measure-shapes'
import { annotationViewSchema, checkPlace, content, placeFields, unit } from './types'

export const MAX_ANNOTATIONS_PER_BATCH = 200

const batchMarkSchema = z
  .object({
    page: placeFields.page,
    shape: z.enum(PIN_SHAPES),
    x: unit,
    y: unit,
    w: placeFields.w,
    h: placeFields.h,
    kind: content.kind,
    body: content.body,
    basis: content.basis,
    assigneeUserId: content.assigneeUserId,
    ...findingFields,
  })
  .strict()
  .superRefine(checkPlace)
  .superRefine(checkFinding)

export type AnnotationBatchMark = z.input<typeof batchMarkSchema>

export const createAnnotationBatchRequestSchema = z
  .object({
    annotations: z.array(batchMarkSchema).min(1).max(MAX_ANNOTATIONS_PER_BATCH),
    findingGroupId: findingFields.findingGroupId,
  })
  .strict()
  .superRefine(({ annotations, findingGroupId }, context) => {
    if (!findingGroupId) return
    annotations.forEach((mark, index) => {
      const problem = !mark.finding
        ? 'a shared group goes with a finding on every annotation'
        : mark.findingGroupId && mark.findingGroupId !== findingGroupId
          ? 'a shared group or one of its own, not both'
          : null
      if (problem) context.addIssue({ code: 'custom', path: ['annotations', index], message: problem })
    })
  })
export type CreateAnnotationBatchRequest = z.input<typeof createAnnotationBatchRequestSchema>

export const annotationBatchResponseSchema = z.object({ annotations: z.array(annotationViewSchema) })
export type AnnotationBatchResponse = z.infer<typeof annotationBatchResponseSchema>
