import { auditScreeningOverride } from '@/lib/upload-screening/service'
import { normalizeOriginPath } from '@/lib/documents/origin-path'
import { assertMayReplaceHeld, shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { acceptedUploadBatchId } from '@/lib/upload-batches/service'
import { announceDocumentUploaded } from '@/lib/analytics/ingest-events'
import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/lib/audit/service'
import { NotFoundError } from '@/lib/api/errors'
import { sessionCollectionName } from '@/lib/retrieval-scope/collection-scope'
import { requireResourceAccess } from '@/lib/sharing/access'
import { assertNoActiveHold } from '@/lib/compliance/holds'
import { assertConversationAcceptsUploads, createConversation } from '@/lib/conversations/service'
import type { DocumentStatus } from '@/lib/documents/document-status'
import { admitUpload } from '@/lib/documents/upload-admission'
import { declareDocuments } from '@/lib/files/declaration'
import { leftToTheSweep } from '@/lib/documents/stale-pending'
import { answeredStatusOf } from '@/lib/documents/upload-answer'
import { admitDocument, forgetFile, storeFile } from '@/lib/storage/admission'
import { documentNameKey } from '@/lib/documents/name-match'
import { reconcileDocumentStatuses, type DocumentMetadata } from '@/lib/documents/reconcile-status'
import { findLiveDocumentByFilename, replaceDocumentFile, type DocumentListRow } from '@/lib/documents/repository'
import { keepReadable } from '@/lib/documents/document-reader'
import { eraseDocument } from '@/lib/documents/forget'
import { retryRacedUpload } from '@/lib/documents/unique-conflicts'
import { recordUploadedVersionOrForget } from '@/lib/documents/version-creation'
import type { AuthorizedSession } from '@/lib/auth/types'
import { storedContentType } from '@/lib/documents/preview-types'
import { quarantineVerdictOf, type QuarantineVerdict } from '@/lib/upload-screening/quarantine'
import {
  deleteSessionDocument as deleteSessionDocumentRow,
  findSessionDocument,
  listSessionDocuments as listSessionDocumentRows,
  SESSION_DOCUMENT_LIST_LIMIT,
} from './repository'

export interface SessionDocumentListResult {
  documents: Array<
    Omit<
      DocumentListRow,
      | 'projectId'
      | 'scope'
      | 'ownerUserId'
      | 'metadata'
      | 'createdBy'
      | 'screeningOutcome'
      | 'screenedHash'
      | 'quarantine'
      | 'ingestFailureCategory'
      | 'ingestRetryable'
    > &
      DocumentMetadata & {
        uploadedAt: string | Date
        quarantine: QuarantineVerdict | null
      }
  >
  collectionName: string
}

const REUPLOADED_AT = 'reuploadedAt'

function uploadedAtOf(metadata: unknown, createdAt: Date): string | Date {
  const again = z.object({ [REUPLOADED_AT]: z.string() }).safeParse(metadata)
  return again.success ? again.data[REUPLOADED_AT] : createdAt
}

export async function listSessionDocuments(
  session: AuthorizedSession,
  conversationId: string,
): Promise<SessionDocumentListResult> {
  await requireResourceAccess(session, 'conversation', conversationId, 'viewer')

  const reader = await shelfReaderFor(session, { scope: 'session', projectId: null })
  const rows = await listSessionDocumentRows(conversationId, session.organizationId, reader, SESSION_DOCUMENT_LIST_LIMIT)
  const reconciled = keepReadable(await reconcileDocumentStatuses(rows, session.organizationId, 'read'), reader)

  return {
    documents: reconciled.map(
      ({
        metadata,
        createdBy: _createdBy,
        projectId: _projectId,
        scope: _scope,
        ownerUserId: _owner,
        ingestFailureCategory: _failure,
        ingestRetryable: _retryable,
        screeningOutcome: _screening,
        screenedHash: _screened,
        quarantine,
        ...row
      }) => ({ ...row, uploadedAt: uploadedAtOf(metadata, row.createdAt), quarantine: quarantineVerdictOf({ quarantine }) })
    ),
    collectionName: sessionCollectionName(conversationId),
  }
}

export interface UploadSessionDocumentInput {
  conversationId: string
  projectId?: string | null
  file: File
  screeningRelease?: boolean
  uploadBatchId?: string | null
  originPath?: string | null
}

export interface UploadSessionDocumentResult {
  documentId: string
  status: DocumentStatus
  filename: string
  collectionName: string
}

export async function uploadSessionDocument(
  session: AuthorizedSession,
  input: UploadSessionDocumentInput,
  request: Request,
): Promise<UploadSessionDocumentResult> {
  const { conversationId, file } = input

  await createConversation(session, { id: conversationId, projectId: input.projectId ?? null, personal: !input.projectId })

  const nameGate = await admitUpload(session, {
    filename: file.name,
    size: file.size,
    originPath: normalizeOriginPath(input.originPath),
    screeningRelease: input.screeningRelease === true,
  })

  const collectionName = sessionCollectionName(conversationId)
  const uploadBatchId = await acceptedUploadBatchId(session, input.uploadBatchId, { scope: 'session', projectId: null })
  const droppedName = documentNameKey(file.name)

  await assertConversationAcceptsUploads(conversationId, session.organizationId)
  const stored = await storeFile(
    session.organizationId,
    { scope: 'session', projectId: null, conversationId, ownerUserId: null },
    { body: file, contentType: storedContentType(file) },
  )
  const bytes = {
    fileId: stored.fileId,
    fileSize: stored.fileSize,
    contentType: storedContentType(file),
    contentHash: stored.contentHash,
    folderId: null,
    createdBy: session.userId,
    uploadBatchId,
  }

  const { documentId, filename, replaced } = await retryRacedUpload(async () => {
    const superseded = await findLiveDocumentByFilename(session.organizationId, { folderId: null, collectionName }, droppedName)
    if (superseded) await assertMayReplaceHeld(session, superseded, droppedName)
    const documentId = superseded?.id ?? crypto.randomUUID()
    const filename = superseded?.filename ?? droppedName

    await assertConversationAcceptsUploads(conversationId, session.organizationId)

    if (superseded) {
      await replaceDocumentFile(session.organizationId, documentId, {
        ...bytes,
        metadata: { [REUPLOADED_AT]: new Date().toISOString() },
      })
    } else {
      await admitDocument({
        id: documentId,
        organizationId: session.organizationId,
        projectId: null,
        scope: 'session',
        conversationId,
        ...bytes,
        filename,
        collectionName,
        status: 'uploaded',
      })
    }
    return { documentId, filename, replaced: Boolean(superseded) }
  }).catch(async (error: unknown) => {
    await forgetFile(session.organizationId, stored.fileId)
    throw error
  })

  await recordUploadedVersionOrForget(session, documentId, request, {
    fileId: stored.fileId,
    contentType: storedContentType(file),
    fileSize: stored.fileSize,
    contentHash: stored.contentHash,
  })

  await declareDocuments(session.organizationId, [documentId]).catch(leftToTheSweep(documentId))

  announceDocumentUploaded(session.organizationId, session.userId, {
    source: 'chat',
    filename,
    documentId,
    uploadId: uploadBatchId,
    replaced,
  })

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'session.document.uploaded',
    targetType: 'document',
    targetId: documentId,
    metadata: {
      conversationId,
      filename: filename.slice(0, 200),
      fileSize: stored.fileSize,
      ...(replaced ? { replaced: true } : {}),
    },
    request,
  })
  await auditScreeningOverride(
    session,
    { documentId, projectId: null, folderId: null, filename, overridden: nameGate.overridden },
    request,
  )

  return {
    documentId,
    status: await answeredStatusOf(session, documentId),
    filename,
    collectionName,
    ...(replaced ? { replaced: true as const } : {}),
  }
}

export async function deleteSessionDocument(
  session: AuthorizedSession,
  documentId: string,
  request: Request,
): Promise<void> {
  const doc = await findSessionDocument(
    documentId,
    session.organizationId,
    await shelfReaderFor(session, { scope: 'session', projectId: null })
  )
  if (!doc?.conversationId) throw new NotFoundError()

  await requireResourceAccess(session, 'conversation', doc.conversationId, 'collaborator')
  await assertNoActiveHold(session.organizationId, 'document', documentId)

  const conversationId = doc.conversationId
  await eraseDocument(doc.id, session.organizationId, (tx) =>
    deleteSessionDocumentRow(documentId, session.organizationId, conversationId, tx),
  )

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'session.document.deleted',
    targetType: 'document',
    targetId: documentId,
    metadata: {
      conversationId: doc.conversationId,
      filename: doc.filename.slice(0, 200),
      collectionName: doc.collectionName,
    },
    request,
  })
}
