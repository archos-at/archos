import { jsonSchemaDocument, type JsonSchemaNode } from '@/lib/api/zod-json-schema'
import { internalRoomGestureResponseSchema, internalRoomResponseSchema } from './room-types'
import {
  internalAnnotationRequestSchema,
  internalAnnotationListResponseSchema,
  internalAnnotationProposeResponseSchema,
  internalAnnotationCreateResponseSchema,
  internalAnnotationUpdateResponseSchema,
  internalAnnotationDeleteResponseSchema,
  internalAnnotationReplyResponseSchema,
} from './types'

export const ANNOTATION_WIRE_SCHEMAS = {
  InternalAnnotationRequest: internalAnnotationRequestSchema,
  InternalAnnotationListResponse: internalAnnotationListResponseSchema,
  InternalAnnotationProposeResponse: internalAnnotationProposeResponseSchema,
  InternalAnnotationCreateResponse: internalAnnotationCreateResponseSchema,
  InternalAnnotationUpdateResponse: internalAnnotationUpdateResponseSchema,
  InternalAnnotationDeleteResponse: internalAnnotationDeleteResponseSchema,
  InternalAnnotationReplyResponse: internalAnnotationReplyResponseSchema,
  InternalRoomResponse: internalRoomResponseSchema,
  InternalRoomGestureResponse: internalRoomGestureResponseSchema,
} as const

export function documentAnnotationsJsonSchema(): JsonSchemaNode {
  return jsonSchemaDocument(ANNOTATION_WIRE_SCHEMAS, {
    title: 'Grid document annotations wire contract',
    description:
      'Generated from apps/workspace/bff/annotations/types.ts. Do not edit by hand: ' +
      'annotation-schema.spec.ts rewrites this file and fails when it is stale.',
  })
}
