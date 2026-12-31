import { z } from 'zod'
import { BFF_JOB_PRIORITY, type BffJobPriority } from '@/lib/db/schema/bff-job-queue'
import { MAIL_IMPORT_SKIP_REASONS } from '@/lib/db/schema/mail-imports'
import { UPLOAD_BATCH_REVISION_NOTICES } from '@/lib/db/schema/upload-batches'
import { filesPrioritySchema } from '@/lib/files-contract/zod.generated'
import { requesterSchema } from './requester'

export const BFF_JOB_KINDS = [
  'root_sort',
  'reindex_project',
  'reingest_failed',
  'bin_documents',
  'restore_binned_documents',
  'restore_bin_entries',
  'purge_bin_entries',
  'move_items',
  'return_moved_items',
  'copy_items',
  'remove_copied_items',
  'keep_server_files',
  'bim_extract',
  'model_picture',
  'mail_import',
  'piloti_wake',
  'piloti_wake_stop',
  'project_intake_read',
  'filing_review',
  'inbox_push',
  'inbox_return',
  'annotation_due_reminders',
  'revision_changes',
  'revision_told',
  'inbound_mail_receive',
  'inbound_mail_suggest',
  'inbound_mail_file',
  'inbound_mail_follow',
  'inbound_mail_sender_file',
  'search_facets_sync',
  'platform_text_index',
  'platform_text_deindex',
  'erase_conversations',
  'site_photo_check',
  'reading_settled',
  'forget_document',
] as const
export type BffJobKind = (typeof BFF_JOB_KINDS)[number]

export function isBffJobKind(value: string): value is BffJobKind {
  return (BFF_JOB_KINDS as readonly string[]).includes(value)
}

export { BFF_JOB_PRIORITY }
export type { BffJobPriority }

export { requesterOf, requesterSchema, type JobRequester } from './requester'

const cursorSchema = z.object({ createdAt: z.string(), id: z.string() })

export const FAILED_NAMES_KEPT = 20

const countsSchema = z.object({
  queued: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  failedNames: z.array(z.string()).max(FAILED_NAMES_KEPT),
})
export type JobCounts = z.infer<typeof countsSchema>

export const emptyCounts = (): JobCounts => ({ queued: 0, skipped: 0, failed: 0, failedNames: [] })

export function recordJobFailure(counts: JobCounts, name: string): void {
  counts.failed += 1
  if (counts.failedNames.length < FAILED_NAMES_KEPT) counts.failedNames.push(name)
}

export const reindexProjectPayloadSchema = z.object({
  projectId: z.string().min(1),
  requester: requesterSchema,
  cursor: cursorSchema.nullable(),
  counts: countsSchema,
})
export type ReindexProjectPayload = z.infer<typeof reindexProjectPayloadSchema>

export const reingestFailedPayloadSchema = z.object({
  requester: requesterSchema,
  cursor: cursorSchema.nullable(),
  counts: countsSchema,
})
export type ReingestFailedPayload = z.infer<typeof reingestFailedPayloadSchema>

export const documentBinRunPayloadSchema = z.object({
  runId: z.guid(),
  requester: requesterSchema,
})
export type DocumentBinRunPayload = z.infer<typeof documentBinRunPayloadSchema>

export const binEntryRunPayloadSchema = z.object({
  runId: z.guid(),
  requester: requesterSchema,
})
export type BinEntryRunPayload = z.infer<typeof binEntryRunPayloadSchema>

export const documentMoveRunPayloadSchema = z.object({
  runId: z.guid(),
  requester: requesterSchema,
  byAgent: z.literal(true).optional(),
})
export type DocumentMoveRunPayload = z.infer<typeof documentMoveRunPayloadSchema>

export const documentCopyRunPayloadSchema = z.object({
  runId: z.guid(),
  requester: requesterSchema,
})
export type DocumentCopyRunPayload = z.infer<typeof documentCopyRunPayloadSchema>

export const keepRunPayloadSchema = z.object({
  runId: z.guid(),
  requester: requesterSchema,
})
export type KeepRunPayload = z.infer<typeof keepRunPayloadSchema>

export const eraseConversationsPayloadSchema = z.object({
  markedAt: z.iso.datetime(),
  requester: requesterSchema,
  cursor: z.string().nullable(),
  counts: countsSchema,
})
export type EraseConversationsPayload = z.infer<typeof eraseConversationsPayloadSchema>

export const rootSortPayloadSchema = z.object({
  runId: z.guid(),
  requester: requesterSchema,
})
export type RootSortPayload = z.infer<typeof rootSortPayloadSchema>

export const bimExtractPayloadSchema = z.object({
  projectId: z.string().nullable(),
  documentId: z.string().min(1),
  filename: z.string().min(1),
  fileId: z.string().min(1),
  priority: filesPrioritySchema.default('normal'),
})
export type BimExtractPayload = z.infer<typeof bimExtractPayloadSchema>

export const modelPicturePayloadSchema = z.object({
  modelId: z.guid(),
  documentId: z.string().min(1),
  runId: z.guid().nullable(),
})
export type ModelPicturePayload = z.infer<typeof modelPicturePayloadSchema>

const settledAttachmentSchema = z.discriminatedUnion('filed', [
  z.object({
    index: z.number().int().nonnegative(),
    filed: z.literal(true),
    filename: z.string(),
    documentId: z.string(),
    folderId: z.string(),
  }),
  z.object({
    index: z.number().int().nonnegative(),
    filed: z.literal(false),
    reason: z.enum(MAIL_IMPORT_SKIP_REASONS),
    nameStop: z.array(z.object({ term: z.string(), segment: z.string(), kind: z.enum(['file', 'folder']) })).optional(),
  }),
])
export type SettledAttachment = z.infer<typeof settledAttachmentSchema>

const mailInFlightSchema = z.object({
  position: z.number().int().nonnegative(),
  folderId: z.string(),
  attachments: z.array(settledAttachmentSchema),
})
export type MailInFlight = z.infer<typeof mailInFlightSchema>

export const mailImportPayloadSchema = z.object({
  importId: z.guid(),
  projectId: z.guid(),
  requester: requesterSchema,
  inFlight: mailInFlightSchema.optional(),
})
export type MailImportPayload = z.infer<typeof mailImportPayloadSchema>

export const agentWakePayloadSchema = z.object({
  wakeId: z.guid(),
  trigger: z.enum(['thread_mention', 'thread_reply', 'assigned']),
  eventId: z.string().min(1).max(128),
  documentId: z.guid(),
  annotationId: z.guid(),
  actor: z.object({ userId: z.string().min(1), email: z.string().nullable() }),
  waits: z.number().int().nonnegative(),
})
export type AgentWakePayload = z.infer<typeof agentWakePayloadSchema>

export const agentWakeStopPayloadSchema = z.object({
  wakeId: z.guid(),
  documentId: z.guid(),
  annotationId: z.guid(),
  actorUserId: z.string().min(1),
})
export type AgentWakeStopPayload = z.infer<typeof agentWakeStopPayloadSchema>

export const projectIntakeReadPayloadSchema = z.object({
  projectId: z.guid(),
  requester: requesterSchema,
})
export type ProjectIntakeReadPayload = z.infer<typeof projectIntakeReadPayloadSchema>

export const filingReviewPayloadSchema = z.object({
  batchId: z.guid(),
  basis: z.enum(['name', 'content']),
  requester: requesterSchema,
})
export type FilingReviewPayload = z.infer<typeof filingReviewPayloadSchema>

export const inboxPushPayloadSchema = z.object({
  itemId: z.guid(),
  recipientUserId: z.string().min(1),
  stamp: z.string().min(1),
  pending: z.array(z.string()).optional(),
  tries: z.number().int().nonnegative().optional(),
})
export const inboxReturnPayloadSchema = z.object({
  itemId: z.guid(),
  recipientUserId: z.string().min(1),
  until: z.iso.datetime(),
})
export type InboxReturnPayload = z.infer<typeof inboxReturnPayloadSchema>

export type InboxPushJobPayload = z.infer<typeof inboxPushPayloadSchema>

const dueReminderCountsSchema = z.object({
  checked: z.number().int().nonnegative(),
  dueSoon: z.number().int().nonnegative(),
  overdue: z.number().int().nonnegative(),
  already: z.number().int().nonnegative(),
  unreachable: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
})
export type DueReminderCounts = z.infer<typeof dueReminderCountsSchema>

export const emptyDueReminderCounts = (): DueReminderCounts => ({
  checked: 0,
  dueSoon: 0,
  overdue: 0,
  already: 0,
  unreachable: 0,
  failed: 0,
})

export const annotationDueRemindersPayloadSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cursor: z.guid().nullable(),
  counts: dueReminderCountsSchema,
})
export type AnnotationDueRemindersPayload = z.infer<typeof annotationDueRemindersPayloadSchema>

export const revisionTellSchema = z.object({
  anchorId: z.string().min(1).max(200),
  actorUserId: z.string().min(1).nullable(),
  versionId: z.guid().nullable(),
  previousUploaderIds: z.array(z.string().min(1)).max(20),
  changeSummary: z.string().max(8000).nullable(),
  audience: z.enum(UPLOAD_BATCH_REVISION_NOTICES).optional(),
})
export type RevisionTell = z.infer<typeof revisionTellSchema>

export const revisionChangesPayloadSchema = z.object({
  documentId: z.guid(),
  versionId: z.guid().nullable(),
  olderDocumentId: z.guid(),
  olderVersionId: z.guid().nullable(),
  actor: z.object({ userId: z.string().min(1), email: z.string().nullable() }),
  pages: z.array(z.number().int().positive()).min(1).optional(),
  tell: revisionTellSchema.optional(),
})
export type RevisionChangesPayload = z.infer<typeof revisionChangesPayloadSchema>

export const revisionToldPayloadSchema = z.object({ newerId: z.guid(), olderId: z.guid(), tell: revisionTellSchema })
export type RevisionToldPayload = z.infer<typeof revisionToldPayloadSchema>

export const sitePhotoCheckPayloadSchema = z.object({
  photoId: z.guid(),
  projectId: z.string().min(1),
  uploader: z.object({ userId: z.string().min(1), email: z.string().nullable() }),
})
export type SitePhotoCheckPayload = z.infer<typeof sitePhotoCheckPayloadSchema>

export const inboundMailReceivePayloadSchema = z.object({
  mailId: z.string().uuid(),
  projectId: z.string().uuid(),
  faults: z.number().int().nonnegative().max(100).optional(),
  dkimFaults: z.number().int().nonnegative().max(100).optional(),
})
export type InboundMailReceivePayload = z.infer<typeof inboundMailReceivePayloadSchema>

export const inboundMailSuggestPayloadSchema = z.object({
  mailId: z.string().uuid(),
  projectId: z.string().uuid(),
})
export type InboundMailSuggestPayload = z.infer<typeof inboundMailSuggestPayloadSchema>

export const inboundMailFilePayloadSchema = z.object({
  projectId: z.string().uuid(),
  mailIds: z.array(z.string().uuid()).min(1).max(20),
  decisionIds: z.array(z.string().uuid()).min(1).max(2_020).optional(),
  /** The text decisions whose filer said „Nicht automatisch“: filing them starts no follow of their E-Mail-Verlauf. */
  noFollow: z.array(z.string().uuid()).min(1).max(20).optional(),
  requester: requesterSchema,
})
export type InboundMailFilePayload = z.infer<typeof inboundMailFilePayloadSchema>

export const inboundMailFollowPayloadSchema = z.object({
  projectId: z.string().uuid(),
  mailId: z.string().uuid(),
  followId: z.string().uuid(),
  requester: requesterSchema,
  waits: z.number().int().nonnegative().default(0),
})
export type InboundMailFollowPayload = z.infer<typeof inboundMailFollowPayloadSchema>

export const inboundMailSenderFilePayloadSchema = z.object({
  mailId: z.string().uuid(),
  projectId: z.string().uuid(),
  waits: z.number().int().nonnegative(),
})
export type InboundMailSenderFilePayload = z.infer<typeof inboundMailSenderFilePayloadSchema>

export interface JobAttempt {
  last: boolean
  jobId?: string
}

export interface JobSliceResult<TPayload> {
  done: boolean
  payload: TPayload
  notBefore?: Date
}

export const readingSettledPayloadSchema = z.object({ documentId: z.string().min(1) })
export type ReadingSettledPayload = z.infer<typeof readingSettledPayloadSchema>

export const forgetDocumentPayloadSchema = z.object({ documentId: z.string().min(1), fileIds: z.array(z.string().min(1)) })
export type ForgetDocumentPayload = z.infer<typeof forgetDocumentPayloadSchema>

export const searchFacetsSyncPayloadSchema = z.object({
  shelfKey: z.string().min(1).max(60),
  afterId: z.guid().nullable(),
  sourceFingerprint: z.string().min(1).max(120),
  written: z.number().int().nonnegative(),
})
export type SearchFacetsSyncPayload = z.infer<typeof searchFacetsSyncPayloadSchema>
