import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError, ServiceUnavailableError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import { filedInOf } from '@/lib/audit/document-names'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canWriteFolder, requireFolderWrite } from '@/lib/authz/folder-access'
import type { Document } from '@/lib/db/schema/documents'
import {
  findDocumentInOrg,
  listQuarantinedDocuments,
  markScreeningReleased,
  QUARANTINE_LIST_LIMIT,
  type QuarantineCursor,
} from '@/lib/documents/repository'
import { internalRead, isHeldAtRest } from '@/lib/documents/document-reader'
import { getAccessibleDocument } from '@/lib/documents/access'
import { documentShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, openRecipientsOf, resolveInboxItemsAnchoredOn, resolveInboxItemsFor } from '@/lib/inbox/service'
import { quarantineReviewersOf } from '@/lib/upload-batches/settle'
import { declareDocuments } from '../files/declaration'
import { quarantineNoticePayload, quarantineVerdictOf, type QuarantineVerdict } from './quarantine'
import { isQuarantineReviewer } from '@/lib/documents/quarantine-reviewers'
import { mayReviewQuarantine } from './quarantine-reviewers'

export { mayReviewQuarantine }

export const NO_DIGEST_DETAILS = Object.freeze({ reason: 'no_digest' })

export interface ReleaseResult {
  id: string
  status: Document['status']
}

export async function releaseQuarantinedDocument(
  session: AuthorizedSession,
  documentId: string,
  request: Request
): Promise<ReleaseResult> {
  const doc = await findDocumentInOrg(documentId, session.organizationId, internalRead('quarantine-review'))
  if (!doc || !(await mayReviewQuarantine(session, doc))) throw new NotFoundError('Document not found')
  if (!isHeldAtRest(doc)) {
    throw new ConflictError('Only a held document can be released', { status: doc.status })
  }
  if (!doc.contentHash) {
    throw new ConflictError(
      'This document has no recorded digest, so its release cannot name its bytes',
      NO_DIGEST_DETAILS
    )
  }
  if (doc.scope === 'project' && doc.projectId) await requireFolderWrite(session, doc.projectId, [doc.folderId])

  const releasedAt = new Date()
  const took = await markScreeningReleased(doc.id, session.organizationId, {
    contentHash: doc.contentHash,
    releasedBy: session.userId,
    releasedAt,
  })
  if (!took) throw new ConflictError('The document changed while it was being released; open it again')
  publishShelfChanged(session.organizationId, documentShelf(doc))
  await settleQuarantineNotices(session.organizationId, doc.id)

  const reasons = quarantineVerdictOf(doc)?.reasons ?? []
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'document.quarantine_released',
    targetType: 'document',
    targetId: doc.id,
    filedIn: filedInOf(doc),
    metadata: {
      projectId: doc.projectId ?? '',
      filename: doc.filename.slice(0, 200),
      reasons: [...new Set(reasons.map((reason) => reason.kind))].join(',').slice(0, 200),
      terms: [...new Set(reasons.flatMap((reason) => (reason.kind === 'term' && reason.term ? [reason.term] : [])))]
        .join(',')
        .slice(0, 200),
    },
    request,
  })

  await declareDocuments(session.organizationId, [doc.id], { readAgain: true })
  const after = await findDocumentInOrg(doc.id, session.organizationId, internalRead('quarantine-review'))
  return { id: doc.id, status: after?.status ?? 'uploaded' }
}

/** One document is decided: who was asked about it is done, and so is each reviewer with nothing held left to decide. */
export async function settleQuarantineNotices(organizationId: string, documentId: string): Promise<void> {
  await resolveInboxItemsAnchoredOn({ organizationId, types: ['document.release_requested'], anchorId: documentId })
  await settleFinishedReviewers(organizationId)
}

/** A document sent back to screening is off the reviewers' list, while its uploader's request for a release still stands. */
export async function settleFinishedReviewers(organizationId: string): Promise<void> {
  await bestEffortInbox('document.quarantined after a decision', organizationId, () => settleReviewersWithNothingHeld(organizationId))
}

async function settleReviewersWithNothingHeld(organizationId: string): Promise<void> {
  const groupKey = inboxGroupKey('document.quarantined', 'organization', organizationId)
  const told = await openRecipientsOf(organizationId, groupKey)
  if (told.length === 0) return
  const held = await listQuarantinedDocuments(organizationId, null)
  if (held.length === QUARANTINE_LIST_LIMIT) return
  const finished: string[] = []
  for (const userId of told) {
    const theirs = await Promise.all(held.map((document) => isQuarantineReviewer(organizationId, document, userId, { strict: true })))
    if (!theirs.includes(true)) finished.push(userId)
  }
  await resolveInboxItemsFor(finished.map((recipientUserId) => ({ organizationId, recipientUserId, groupKey })))
}

export interface ReleaseRequestResult {
  id: string
  notified: number
}

export async function requestQuarantineRelease(
  session: AuthorizedSession,
  documentId: string
): Promise<ReleaseRequestResult> {
  const doc = await getAccessibleDocument(session, documentId)
  if (doc.createdBy !== session.userId) throw new ForbiddenError('Only the uploader asks for a release')
  if (!isHeldAtRest(doc)) {
    throw new ConflictError('Only a held document can be asked for', { status: doc.status })
  }

  const reviewers = (await reviewersToAsk(session.organizationId, doc)).filter((userId) => userId !== session.userId)
  await emitInboxItems(
    reviewers.map((reviewer) => ({
      organizationId: session.organizationId,
      recipientUserId: reviewer,
      type: 'document.release_requested' as const,
      resourceType: 'organization' as const,
      resourceId: session.organizationId,
      anchorId: doc.id,
      actorUserId: session.userId,
      groupKey: inboxGroupKey('document.release_requested', 'organization', session.organizationId, doc.id),
      payload: quarantineNoticePayload(doc),
    }))
  )
  return { id: doc.id, notified: reviewers.length }
}

async function reviewersToAsk(organizationId: string, doc: Document): Promise<string[]> {
  try {
    return await quarantineReviewersOf(organizationId, doc)
  } catch (error) {
    console.warn(`[upload-screening] the reviewers of ${doc.id} could not be looked up:`, error)
    throw new ServiceUnavailableError('Who may review this document could not be looked up. Try again shortly.')
  }
}

export interface QuarantineReviewAccess {
  canReview: boolean
  canAskForReview: boolean
}

export async function quarantineReviewAccess(
  session: AuthorizedSession,
  documentId: string
): Promise<QuarantineReviewAccess> {
  const doc = await getAccessibleDocument(session, documentId)
  if (!isHeldAtRest(doc)) return { canReview: false, canAskForReview: false }
  const canReview =
    (await mayReviewQuarantine(session, doc)) &&
    (doc.scope !== 'project' || !doc.projectId || (await canWriteFolder(session, doc.projectId, doc.folderId)))
  return { canReview, canAskForReview: !canReview && doc.scope !== 'personal' && doc.createdBy === session.userId }
}

export interface QuarantineQueueItem {
  id: string
  held: 'quarantined' | 'unscreened'
  filename: string
  scope: Document['scope']
  projectId: string | null
  conversationId: string | null
  uploadedBy: string
  quarantinedAt: string
  verdict: QuarantineVerdict | null
}

export interface QuarantineQueue {
  items: QuarantineQueueItem[]
  /** Held files are left that this list does not show. */
  more: boolean
}

export const QUARANTINE_QUEUE_PAGES = 10

export async function listQuarantineQueue(session: AuthorizedSession): Promise<QuarantineQueue> {
  const verdictByPlace = new Map<string, Promise<boolean>>()
  const mayReview = (row: Document): Promise<boolean> => {
    const key = `${row.scope}:${row.projectId ?? ''}:${row.folderId ?? ''}`
    let allowed = verdictByPlace.get(key)
    if (!allowed) {
      allowed = mayReviewQuarantine(session, row)
      verdictByPlace.set(key, allowed)
    }
    return allowed
  }

  const visible: Document[] = []
  let cursor: QuarantineCursor | null = null
  let readToTheEnd = false
  for (let page = 0; page < QUARANTINE_QUEUE_PAGES && visible.length <= QUARANTINE_LIST_LIMIT; page += 1) {
    const rows = await listQuarantinedDocuments(session.organizationId, cursor)
    const verdicts = await Promise.all(rows.map(mayReview))
    visible.push(...rows.filter((_, index) => verdicts[index]))
    if (rows.length < QUARANTINE_LIST_LIMIT) {
      readToTheEnd = true
      break
    }
    const last = rows[rows.length - 1]
    cursor = { updatedAt: new Date(last.updatedAt), id: last.id }
  }

  const items = visible.slice(0, QUARANTINE_LIST_LIMIT).map((row) => ({
    id: row.id,
    held: row.status === 'quarantined' ? ('quarantined' as const) : ('unscreened' as const),
    filename: row.filename,
    scope: row.scope,
    projectId: row.projectId,
    conversationId: row.conversationId,
    uploadedBy: row.createdBy,
    quarantinedAt: new Date(row.updatedAt).toISOString(),
    verdict: quarantineVerdictOf(row),
  }))
  return { items, more: !readToTheEnd || visible.length > items.length }
}
