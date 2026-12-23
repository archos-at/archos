import { z } from 'zod'
import { DOCUMENT_LIFECYCLES, DOCUMENT_VERSION_ORIGINS, DOCUMENT_VERSION_STANDINGS } from './lifecycle-vocabulary'
import { mailOriginViewSchema } from './mail-origin-schema'

export { mailOriginViewSchema } from './mail-origin-schema'

export const NOT_AGENT_OWN = 'not-agent-own'
export {
  REVIEW_QUEUE_ROLES,
  reviewQueueQuerySchema,
  type ReviewQueueQuery,
  type ReviewQueueResponse,
} from './review-queue-types'

export {
  DOCUMENT_LIFECYCLES,
  DOCUMENT_SUBMIT_ACTORS,
  DOCUMENT_VERSION_ORIGINS,
  DOCUMENT_VERSION_STANDINGS,
  DOCUMENT_VERSION_STATES,
  OPEN_DOCUMENT_VERSION_STATES,
  WRITTEN_DOCUMENT_VERSION_STATES,
  type DocumentLifecycle,
  type DocumentSubmitActor,
  type DocumentVersionOrigin,
  type DocumentVersionStanding,
  type DocumentVersionState,
} from './lifecycle-vocabulary'

export {
  AGENT_REACHABLE_OPS,
  DOCUMENT_VERSION_EFFECTS,
  DOCUMENT_VERSION_OPS,
  DOCUMENT_VERSION_TRANSITIONS,
  findDocumentVersionTransition,
  transitionsForOp,
  type DocumentLifecycleAuditAction,
  type DocumentLifecyclePermission,
  type DocumentVersionEffect,
  type DocumentVersionOp,
  type DocumentVersionTransition,
  type RoundPosition,
  type TransitionActor,
} from './lifecycle-transitions'

export const MAX_REVIEW_COMMENT_LENGTH = 4000

export const reviewCommentSchema = z.string().trim().min(1).max(MAX_REVIEW_COMMENT_LENGTH)

export const forkDraftRequestSchema = z.object({}).strict()

export const replaceContentRequestSchema = z
  .object({
    content: z.string().max(2_000_000),
    ifMatch: z.string().min(1),
  })
  .strict()

export const MAX_SUBMIT_ORDER_LENGTH = 500

export const submitOrderMessageSchema = z.string().trim().min(1).max(MAX_SUBMIT_ORDER_LENGTH)

export const submitDueAtSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) => {
      if (!/^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/.test(value)) return false
      const parsed = new Date(value)
      if (Number.isNaN(parsed.getTime())) return false
      const datePart = value.slice(0, 10)
      const [year, month, day] = datePart.split('-').map(Number)
      if (value.length === 10 || value[10] === 'T' || value[10] === ' ') {
        const utc = new Date(Date.UTC(year, (month ?? 1) - 1, day))
        return (
          utc.getUTCFullYear() === year &&
          utc.getUTCMonth() === (month ?? 1) - 1 &&
          utc.getUTCDate() === day
        )
      }
      return true
    },
    { message: 'Invalid date' },
  )

export const submitRequestSchema = z
  .object({
    reviewerUserIds: z.array(z.string().min(1)).max(20).default([]),
    reviewer: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('One colleague by name or email, instead of `reviewerUserIds`; an unknown or ambiguous name is refused.'),
    orderMessage: submitOrderMessageSchema.optional(),
    dueAt: submitDueAtSchema.optional(),
  })
  .strict()

export const OVER_NEWER_CHOICES = ['warn', 'accept'] as const

export const overNewerSchema = z.enum(OVER_NEWER_CHOICES)

export const overOlderSchema = z.enum(OVER_NEWER_CHOICES)

export const approveRequestSchema = z
  .object({
    comment: reviewCommentSchema.optional(),
    ifMatch: z.string().min(1).optional(),
    overNewer: overNewerSchema.optional(),
    overOlder: overOlderSchema.optional(),
  })
  .strict()

export const fileDraftRequestSchema = z
  .object({
    ifMatch: z.string().min(1).optional(),
    overNewer: overNewerSchema.optional(),
    overOlder: overOlderSchema.optional(),
  })
  .strict()

export const agentApproveRequestSchema = approveRequestSchema
  .omit({ overNewer: true, overOlder: true })
  .extend({ ifMatch: z.string().min(1) })

export const withdrawRequestSchema = z.object({}).strict()

export const discardRequestSchema = z.object({ ifMatch: z.string().min(1).optional() }).strict()

export const agentDiscardRequestSchema = z.object({ ifMatch: z.string().min(1) }).strict()

export const restoreRequestSchema = z.object({}).strict()

export const STALE_DRAFT_REASON = 'stale_draft'

const versionRefSchema = z.object({
  versionId: z.string(),
  versionNumber: z.number().int(),
})

export const staleDraftSchema = z.object({
  reason: z.literal(STALE_DRAFT_REASON),
  draft: versionRefSchema,
  base: versionRefSchema.nullable(),
  current: versionRefSchema.extend({
    publishedBy: z.string().nullable(),
    publishedAt: z.string().nullable(),
    changeNote: z.string().nullable(),
  }),
  compare: z.object({ from: z.string(), to: z.string() }),
})

export type StaleDraft = z.infer<typeof staleDraftSchema>

export const behindSchema = z.object({
  baseVersionNumber: z.number().int().nullable(),
  currentVersionId: z.string(),
  currentVersionNumber: z.number().int(),
})

export type Behind = z.infer<typeof behindSchema>

export const refuseRequestSchema = z
  .object({
    comment: reviewCommentSchema,
    delegateRevision: z.boolean().optional(),
    ifMatch: z.string().min(1).optional(),
  })
  .strict()

export const agentRefuseRequestSchema = refuseRequestSchema.extend({ ifMatch: z.string().min(1) })

export const archiveRequestSchema = z.object({}).strict()

export const documentVersionViewSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  versionNumber: z.number().int(),
  state: z.enum(DOCUMENT_VERSION_STANDINGS),
  contentType: z.string().nullable(),
  fileSize: z.number().int().nullable(),
  contentHash: z.string().nullable(),
  submittedBy: z.string().nullable(),
  submittedAt: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  publishedBy: z.string().nullable(),
  publishedAt: z.string().nullable(),
  reviewComment: z.string().nullable(),
  changeNote: z.string().nullable().optional(),
  origin: z.enum(DOCUMENT_VERSION_ORIGINS).optional(),
  createdBy: z.string(),
  createdByActor: z.enum(['human', 'agent']).optional(),
  baseVersionId: z.string().nullable().optional(),
  restoredFromVersionId: z.string().nullable().optional(),
  behind: behindSchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** When it came by itself from a model somebody had open; absent for a version a person or the agent put there. */
  copiedAt: z.string().optional(),
  bytesReadable: z.boolean().optional(),
  mailOrigins: z.array(mailOriginViewSchema).optional(),
})

export type DocumentVersionView = z.infer<typeof documentVersionViewSchema>

export const documentVersionListResponseSchema = z.object({
  documentId: z.string(),
  lifecycle: z.enum(DOCUMENT_LIFECYCLES),
  publishedVersionId: z.string().nullable(),
  versions: z.array(documentVersionViewSchema),
  reviewerUserIds: z.array(z.string()).optional(),
  people: z.array(z.object({ userId: z.string(), name: z.string() })).optional(),
})

export type DocumentVersionListResponse = z.infer<typeof documentVersionListResponseSchema>

export const documentVersionResponseSchema = z.object({ version: documentVersionViewSchema })

export type DocumentVersionResponse = z.infer<typeof documentVersionResponseSchema>

export const documentVersionDiffResponseSchema = z.object({
  from: z.object({ version: documentVersionViewSchema, content: z.string() }),
  to: z.object({ version: documentVersionViewSchema, content: z.string() }),
})

export type DocumentVersionDiffResponse = z.infer<typeof documentVersionDiffResponseSchema>

export const documentArchiveResponseSchema = z.object({
  documentId: z.string(),
  lifecycle: z.enum(DOCUMENT_LIFECYCLES),
})

export type DocumentArchiveResponse = z.infer<typeof documentArchiveResponseSchema>

export const DOCUMENT_LIFECYCLE_WIRE_SCHEMAS = {
  replaceContentRequest: replaceContentRequestSchema,
  submitRequest: submitRequestSchema,
  documentVersionView: documentVersionViewSchema,
  documentVersionListResponse: documentVersionListResponseSchema,
  documentVersionResponse: documentVersionResponseSchema,
} as const
