import 'server-only'
import type { Document } from '@/lib/db/schema/documents'
import { withSystemReader } from '@/lib/db/tenant-context'
import type { UploadBatch } from '@/lib/db/schema/upload-batches'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { internalRead } from '@/lib/documents/document-reader'
import { isQuarantineReviewer } from '@/lib/documents/quarantine-reviewers'
import { announceSettledVersions } from '@/lib/documents/revision-notify'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, type InboxEmission } from '@/lib/inbox/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { queueIntakeReadsAfterUpload } from '@/lib/project-intake/trigger'
import { queueFilingReviewsAfterSettle } from '@/lib/filing/trigger'
import { loadOrganizationDirectoryStrict } from '@/lib/sharing/directory'
import { quarantineNoticePayload } from '@/lib/upload-screening/quarantine'
import { auditOwedQuarantines, QUARANTINE_AUDIT_GRACE_MS, QUARANTINE_AUDIT_WINDOW_MS } from '@/lib/upload-screening/quarantine-audit'
import { listUntoldQuarantineDecisions, markQuarantineReviewersTold } from '@/lib/upload-screening/repository'
import { batchIdsOfDocuments, completeSettledBatches, latestBatchDocumentAt, reopenCompletedBatches } from './repository'
import { uploadReportFor } from './upload-report-service'

export interface SettledDocument {
  id: string
  status: string
  correction?: boolean
}

export async function onDocumentsSettled(organizationId: string, settled: readonly SettledDocument[]): Promise<void> {
  if (settled.length === 0) return
  const quarantined = settled.filter((row) => row.status === 'quarantined').map((row) => row.id)
  if (quarantined.length > 0) await onQuarantined(organizationId, quarantined)
  try {
    const batchIds = await batchIdsOfDocuments(
      organizationId,
      settled.map((row) => row.id)
    )
    await settleUploadBatches(organizationId, batchIds)
  } catch (error) {
    console.warn('[upload-batches] settling after reconciliation failed; the sweep retries:', error)
  }
  void announceSettledVersions(
    organizationId,
    settled
      .filter((row) => !row.correction && row.status !== 'quarantined' && row.status !== 'cancelled')
      .map((row) => row.id)
  ).catch((error) => console.warn('[upload-batches] announcing new Fassungen failed:', error))
}

export async function settleUploadBatches(organizationId: string, batchIds: readonly string[]): Promise<UploadBatch[]> {
  const completedAt = new Date()
  const completed = await completeSettledBatches(organizationId, batchIds, completedAt)
  if (completed.length === 0) return completed
  try {
    const announced = completed.filter((batch) => batch.announcesCompletion)
    const outcomes = await Promise.all(announced.map((batch) => completionEmission(batch)))
    const emissions = outcomes.filter((emission) => emission !== null)
    if (emissions.length > 0) await emitInboxItems(emissions)
  } catch (error) {
    await reopenCompletedBatches(
      organizationId,
      completed.map((batch) => batch.id),
      completedAt
    )
    throw error
  }
  await startIntakeReadings(organizationId, completed)
  await queueFilingReviewsAfterSettle(organizationId, completed)
  return completed
}

async function startIntakeReadings(organizationId: string, completed: readonly UploadBatch[]): Promise<void> {
  try {
    await queueIntakeReadsAfterUpload(organizationId, completed)
  } catch (error) {
    console.warn('[upload-batches] queueing the intake reading failed; the next upload or a click starts it:', error)
  }
}

async function projectNameOf(batch: UploadBatch): Promise<string | null> {
  if (batch.scope !== 'project' || !batch.projectId) return null
  const project = await findProjectInOrg(batch.projectId, batch.organizationId)
  return project?.name ?? null
}

async function completionEmission(batch: UploadBatch): Promise<InboxEmission | null> {
  if ((await latestBatchDocumentAt(batch.organizationId, batch.id)) === null) return null
  const [subject, report] = await Promise.all([
    projectNameOf(batch),
    uploadReportFor(batch).catch(() => null),
  ])
  return {
    organizationId: batch.organizationId,
    recipientUserId: batch.createdBy,
    type: 'upload.completed',
    resourceType: 'upload_batch',
    resourceId: batch.id,
    anchorId: batch.id,
    actorUserId: null,
    groupKey: inboxGroupKey('upload.completed', 'upload_batch', batch.id, batch.id),
    payload: { ...(subject ? { subject } : {}), ...(report ? { report } : {}) },
  }
}

export async function quarantineReviewersOf(organizationId: string, document: Document): Promise<string[]> {
  const directory = await loadOrganizationDirectoryStrict(organizationId)
  const verdicts = await Promise.all(
    [...directory.keys()].map(async (userId) =>
      (await isQuarantineReviewer(organizationId, document, userId, { strict: true })) ? userId : null
    )
  )
  return verdicts.filter((userId): userId is string => userId !== null)
}

async function onQuarantined(organizationId: string, documentIds: readonly string[]): Promise<void> {
  await auditOwedQuarantines(organizationId, documentIds)
  await tellAndNote(organizationId, documentIds)
}

/** A document left unnoted keeps its decision untold, and the sweep tells its reviewers. */
async function tellAndNote(organizationId: string, documentIds: readonly string[]): Promise<number> {
  const untold = await tellQuarantineReviewers(organizationId, documentIds)
  const told = documentIds.filter((documentId) => !untold.includes(documentId))
  try {
    await markQuarantineReviewersTold(organizationId, told, new Date())
  } catch (error) {
    console.warn(`[upload-batches] that the reviewers of ${told.join(', ')} were told was not noted:`, error)
    return 0
  }
  return told.length
}

/** Returns the documents whose reviewers could not be told. */
async function tellQuarantineReviewers(organizationId: string, documentIds: readonly string[]): Promise<string[]> {
  const emissions: InboxEmission[] = []
  const untold: string[] = []
  for (const documentId of documentIds) {
    try {
      emissions.push(...(await quarantineEmissions(organizationId, documentId)))
    } catch (error) {
      console.warn(`[upload-batches] the reviewers of ${documentId} could not be looked up:`, error)
      untold.push(documentId)
    }
  }
  try {
    await emitInboxItems(emissions)
  } catch (error) {
    console.warn('[upload-batches] the reviewers of held documents could not be told:', error)
    return [...documentIds]
  }
  return untold
}

async function quarantineEmissions(organizationId: string, documentId: string): Promise<InboxEmission[]> {
  const document = await findDocumentInOrg(documentId, organizationId, internalRead('audit'))
  if (document?.status !== 'quarantined') return []
  const reviewers = await quarantineReviewersOf(organizationId, document)
  return reviewers.map((recipientUserId) => ({
    organizationId,
    recipientUserId,
    type: 'document.quarantined',
    resourceType: 'organization',
    resourceId: organizationId,
    actorUserId: document.createdBy,
    groupKey: inboxGroupKey('document.quarantined', 'organization', organizationId),
    payload: quarantineNoticePayload(document),
  }))
}

export const QUARANTINE_NOTICE_SWEEP_LIMIT = 50

export async function sendOwedQuarantineNotices(now: Date = new Date()): Promise<number> {
  const owed = await listUntoldQuarantineDecisions(
    new Date(now.getTime() - QUARANTINE_AUDIT_WINDOW_MS),
    new Date(now.getTime() - QUARANTINE_AUDIT_GRACE_MS),
    QUARANTINE_NOTICE_SWEEP_LIMIT
  )
  let told = 0
  for (const organizationId of new Set(owed.map((decision) => decision.organizationId))) {
    const documentIds = new Set(
      owed.filter((decision) => decision.organizationId === organizationId).map((decision) => decision.documentId)
    )
    told += await withSystemReader(organizationId, 'ingestion-recovery', () => tellAndNote(organizationId, [...documentIds]))
  }
  return told
}
