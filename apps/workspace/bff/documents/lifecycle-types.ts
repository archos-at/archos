import { z } from 'zod'
import { DOCUMENT_LIFECYCLES, DOCUMENT_VERSION_ORIGINS, DOCUMENT_VERSION_STANDINGS } from './lifecycle-vocabulary'
import { mailOriginViewSchema } from './mail-origin-schema'
import { AGENT_FILE_CONTENT_TYPES, AGENT_FILE_MAX_BASE64_LENGTH, AGENT_FILE_MAX_BYTES } from './agent-file-types'

export { mailOriginViewSchema } from './mail-origin-schema'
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
    orderMessage: submitOrderMessageSchema.optional(),
    dueAt: submitDueAtSchema.optional(),
  })
  .strict()

export const OVER_NEWER_CHOICES = ['warn', 'accept'] as const

/** `accept`: the person compared the newer version and lets this draft go over it (`stale_draft`). */
export const overNewerSchema = z.enum(OVER_NEWER_CHOICES)

/** `accept`: the person lets a restored draft with an older title block become current (`older_title_block`). */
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

export const withdrawRequestSchema = z.object({}).strict()

export const discardRequestSchema = z.object({ ifMatch: z.string().min(1).optional() }).strict()

export const restoreRequestSchema = z.object({}).strict()

export const STALE_DRAFT_REASON = 'stale_draft'

const versionRefSchema = z.object({
  versionId: z.string(),
  versionNumber: z.number().int(),
})

/** What a 409 `stale_draft` carries, so the person's yes is informed. */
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

/** A draft forked from an older current version: what its standing says beside it. */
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

export const archiveRequestSchema = z.object({}).strict()

export const internalDocumentVersionOpSchema = z.enum(['create', 'update', 'submit', 'withdraw', 'discard'])

const agentFileContentTypeSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .describe(`One of: ${AGENT_FILE_CONTENT_TYPES.join(', ')}. text/csv is refused: file tables as .xlsx.`)

const agentFileBase64Schema = z
  .base64()
  .min(1)
  .max(AGENT_FILE_MAX_BASE64_LENGTH, { message: `The file exceeds ${AGENT_FILE_MAX_BYTES / 1_000_000} MB` })

export const internalDocumentVersionRequestSchema = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('create'),
      projectId: z.guid(),
      ref: z.string().min(1).max(200),
      title: z.string().trim().min(1).max(200),
      content: z.string().max(2_000_000),
      folder: z.string().trim().min(1).max(500).optional(),
    })
    .strict(),
  z
    .object({
      op: z.literal('update'),
      documentId: z.guid(),
      versionId: z.guid(),
      content: z.string().max(2_000_000),
      ifMatch: z.string().min(1),
    })
    .strict(),
  z
    .object({
      op: z.literal('create_file'),
      projectId: z.guid(),
      ref: z.string().min(1).max(200),
      title: z.string().trim().min(1).max(200),
      filename: z.string().trim().min(1).max(255).optional(),
      folder: z.string().trim().min(1).max(500).optional(),
      sourceDocumentId: z.guid().optional(),
      contentType: agentFileContentTypeSchema,
      contentBase64: agentFileBase64Schema,
    })
    .strict(),
  z
    .object({
      op: z.literal('update_file'),
      documentId: z.guid(),
      versionId: z.guid(),
      contentType: agentFileContentTypeSchema,
      contentBase64: agentFileBase64Schema,
      ifMatch: z.string().min(1),
    })
    .strict(),
  z
    .object({
      op: z.literal('status'),
      documentId: z.guid(),
    })
    .strict(),
  z
    .object({
      op: z.literal('revise_file'),
      documentId: z.guid(),
      versionId: z.guid().optional(),
      ifMatch: z.string().min(1).max(128),
      contentType: agentFileContentTypeSchema,
      contentBase64: agentFileBase64Schema,
      changeNote: z.string().trim().max(500).optional(),
    })
    .strict(),
  z
    .object({
      op: z.literal('submit'),
      documentId: z.guid(),
      versionId: z.guid(),
      reviewerUserIds: z.array(z.string().min(1)).max(20).default([]),
      reviewer: z.string().trim().min(1).max(200).optional(),
    })
    .strict(),
  z
    .object({
      op: z.literal('withdraw'),
      documentId: z.guid(),
      versionId: z.guid(),
    })
    .strict(),
  z
    .object({
      op: z.literal('discard'),
      documentId: z.guid(),
      versionId: z.guid(),
    })
    .strict(),
])

export type InternalDocumentVersionRequest = z.infer<typeof internalDocumentVersionRequestSchema>

export const documentVersionViewSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  versionNumber: z.number().int(),
  /** Where the version stands (`versionStanding`), never the stored state. */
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
  /** Set on a draft whose base is no longer the current version. */
  behind: behindSchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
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
  internalDocumentVersionRequest: internalDocumentVersionRequestSchema,
  replaceContentRequest: replaceContentRequestSchema,
  submitRequest: submitRequestSchema,
  documentVersionView: documentVersionViewSchema,
  documentVersionListResponse: documentVersionListResponseSchema,
  documentVersionResponse: documentVersionResponseSchema,
} as const
