import 'server-only'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { recordAuditEvent } from '@/lib/audit/service'
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { OFFICE_SHELF } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { toListedDocuments, toListedLevelPage, type ListedDocument, type ListedLevelPage } from '@/lib/documents/shelf-listing'
import {
  uploadToShelf,
  type ShelfUploadInput,
  type UploadConflictPolicy,
  type UploadDocumentResult,
  type UploadSource,
} from '@/lib/documents/shelf-upload'
import { asRead, type CompleteLevelPage } from '@/lib/documents/repository/levels'
import type { DocumentLevelQuery } from '@/lib/documents/list-query'
import { findLiveDocumentByFilename, type DocumentNameMatchRow } from '@/lib/documents/repository'
import { documentNameKey } from '@/lib/documents/name-match'
import { NAME_TAKEN_DETAILS } from '@/lib/documents/name-taken'
import { numberedFilename } from '@/lib/mail-import/naming'
import { revisionCandidatesOnShelf } from '@/lib/documents/revision-candidates'
import type { RevisionCandidateMatch } from '@/lib/documents/name-probe-types'
import { eraseDocument } from '@/lib/documents/forget'
import { assertNoActiveHold } from '@/lib/compliance/holds'
import type { DocumentAuthor } from '@/lib/db/schema/documents'
import type { AuthorizedSession } from '@/lib/auth/types'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import type { ShelfReader } from '@/lib/documents/document-reader'
import { officeShelfCollectionName } from './collection'
import { officeShelfHiddenFolderIds } from './folder-service'
import { STANDARDS_FOLDER_NAME } from './standards-folder'
import {
  deleteOfficeShelfDocument as deleteOfficeShelfDocumentRow,
  findOfficeShelfDocument,
  findOfficeShelfDocumentsByFilenames,
  findOfficeShelfDocumentsByNames,
  listOfficeShelfDocumentLevel,
} from './repository'

export interface OfficeShelfListResult extends ListedLevelPage {
  collectionName: string
  canManage: boolean
}

function officeShelfReader(session: AuthorizedSession): Promise<ShelfReader> {
  return shelfReaderFor(session, { scope: 'office_shelf', projectId: null })
}

export async function listOfficeShelf(
  session: AuthorizedSession,
  {
    includeStandards = false,
    ...options
  }: { authoredBy?: DocumentAuthor; includeArchived?: boolean; includeStandards?: boolean; level: DocumentLevelQuery },
  complete: CompleteLevelPage = asRead,
): Promise<OfficeShelfListResult> {
  const [reader, hiddenFolderIds] = await Promise.all([
    officeShelfReader(session),
    includeStandards ? [] : officeShelfHiddenFolderIds(session),
  ])
  const filters = { ...options, hiddenFolderIds, reader }
  const page = await listOfficeShelfDocumentLevel(session.organizationId, filters)
  return {
    ...(await toListedLevelPage(session, await complete(page, OFFICE_SHELF, session.organizationId, filters), reader)),
    collectionName: officeShelfCollectionName(session.organizationId),
    canManage: canManageOfficeShelf(session),
  }
}

export async function resolveOfficeShelfDocumentsByName(
  session: AuthorizedSession,
  filenames: readonly string[],
): Promise<ListedDocument[]> {
  const reader = await officeShelfReader(session)
  const rows = await findOfficeShelfDocumentsByFilenames(session.organizationId, filenames, { reader })
  return toListedDocuments(session, rows, reader)
}

export async function probeOfficeShelfDocumentNames(
  session: AuthorizedSession,
  names: readonly string[],
): Promise<DocumentNameMatchRow[]> {
  const [reader, hiddenFolderIds] = await Promise.all([officeShelfReader(session), officeShelfHiddenFolderIds(session)])
  return findOfficeShelfDocumentsByNames(session.organizationId, names, { hiddenFolderIds, reader })
}

export async function probeOfficeShelfRevisionCandidates(
  session: AuthorizedSession,
  names: readonly string[],
): Promise<RevisionCandidateMatch[]> {
  const [reader, hiddenFolderIds] = await Promise.all([officeShelfReader(session), officeShelfHiddenFolderIds(session)])
  return revisionCandidatesOnShelf(OFFICE_SHELF, session.organizationId, names, { hiddenFolderIds, reader })
}

export type UploadOfficeShelfDocumentResult = UploadDocumentResult

export interface OfficeShelfUploadInput extends Omit<ShelfUploadInput, 'file' | 'folderId'> {
  folderId?: string | null
}

const inTree = (hidden: readonly string[], folderId: string | null | undefined): boolean => !!folderId && hidden.includes(folderId)

const NUMBERED_NAMES = 100

async function nameBesideStandards(
  session: AuthorizedSession,
  file: UploadSource,
  folderId: string | null,
  hidden: readonly string[],
): Promise<UploadSource> {
  if (!folderId || !inTree(hidden, folderId)) return file
  const place = { folderId, collectionName: officeShelfCollectionName(session.organizationId) }
  const filename = documentNameKey(file.name)
  if (!(await findLiveDocumentByFilename(session.organizationId, place, filename))) return file
  for (let n = 2; n <= NUMBERED_NAMES; n += 1) {
    const name = numberedFilename(filename, n)
    if (!(await findLiveDocumentByFilename(session.organizationId, place, name))) {
      return file instanceof File ? new File([file], name, { type: file.type, lastModified: file.lastModified }) : { ...file, name }
    }
  }
  throw new ConflictError(
    `"${filename}" and its numbered names are all taken in this folder of the Bürobibliothek. Rename the file to upload it.`,
    NAME_TAKEN_DETAILS,
  )
}

async function assertRevisionOfOnSameSide(
  session: AuthorizedSession,
  revisionOf: string | null | undefined,
  folderId: string | null,
  hidden: readonly string[],
): Promise<void> {
  if (!revisionOf) return
  const older = await findOfficeShelfDocument(revisionOf, session.organizationId, await officeShelfReader(session))
  if (!older || inTree(hidden, older.folderId) === inTree(hidden, folderId)) return
  throw new UnprocessableError(
    `revisionOf names a document on the other side of ${STANDARDS_FOLDER_NAME}; a new version of a norm goes through the norms, and a norm is no version of an Ordner file.`,
  )
}

async function standardsAwareFile(
  session: AuthorizedSession,
  file: UploadSource,
  { folderId, revisionOf, onConflict }: { folderId: string | null; revisionOf?: string | null; onConflict: UploadConflictPolicy },
): Promise<UploadSource> {
  const hidden = await officeShelfHiddenFolderIds(session)
  if (hidden.length === 0) return file
  await assertRevisionOfOnSameSide(session, revisionOf, folderId, hidden)
  return onConflict === 'skip' ? file : nameBesideStandards(session, file, folderId, hidden)
}

export async function assertMoveKeepsOutOfStandards(
  session: AuthorizedSession,
  documentId: string,
  folderId: string | null,
): Promise<void> {
  if (!folderId) return
  const hidden = await officeShelfHiddenFolderIds(session)
  if (!inTree(hidden, folderId)) return
  const document = await findOfficeShelfDocument(documentId, session.organizationId, await officeShelfReader(session))
  if (!document || inTree(hidden, document.folderId)) return
  throw new UnprocessableError(
    `A file comes under ${STANDARDS_FOLDER_NAME} only as a norm: take it with base-knowledge-change \`act: propose\` or the norm dialog, which files it there.`,
  )
}

export async function isUnderStandards(session: AuthorizedSession, folderId: string | null): Promise<boolean> {
  if (!folderId) return false
  return inTree(await officeShelfHiddenFolderIds(session), folderId)
}

export async function uploadOfficeShelfDocument(
  session: AuthorizedSession,
  file: UploadSource,
  request: Request | undefined,
  { folderId = null, originPath = null, screeningRelease, uploadBatchId, revisionOf, beforeDispatch, originConversationId, onConflict, uploadKey }: OfficeShelfUploadInput,
): Promise<UploadOfficeShelfDocumentResult> {
  const named = await standardsAwareFile(session, file, { folderId, revisionOf, onConflict })
  return uploadToShelf(
    session,
    OFFICE_SHELF,
    {
      file: named,
      folderId,
      originPath,
      screeningRelease,
      uploadBatchId,
      revisionOf,
      beforeDispatch,
      onConflict,
      uploadKey,
      ...(originConversationId ? { originConversationId } : {}),
    },
    request,
  )
}

export interface OfficeShelfRemoval {
  database: 'removed'
  search: 'removed' | 'failed' | 'none'
  objects: 'removed' | 'partial'
}

export async function deleteOfficeShelfDocument(
  session: AuthorizedSession,
  documentId: string,
  request?: Request,
): Promise<OfficeShelfRemoval> {
  if (!canManageOfficeShelf(session)) throw new ForbiddenError()

  const doc = await findOfficeShelfDocument(documentId, session.organizationId, await officeShelfReader(session))
  if (!doc) throw new NotFoundError()
  await assertNoActiveHold(session.organizationId, 'document', documentId)

  await eraseDocument(doc.id, session.organizationId, (tx) => deleteOfficeShelfDocumentRow(documentId, session.organizationId, tx))
  publishShelfChanged(session.organizationId, OFFICE_SHELF)

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'office_shelf.document.deleted',
    targetType: 'document',
    targetId: documentId,
    metadata: { filename: doc.filename.slice(0, 200), collectionName: doc.collectionName },
    request,
  })
  return { database: 'removed', search: 'removed', objects: 'removed' }
}
