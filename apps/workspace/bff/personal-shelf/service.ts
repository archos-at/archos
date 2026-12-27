import 'server-only'
import { recordAuditEvent } from '@/lib/audit/service'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { assertNoActiveHold } from '@/lib/compliance/holds'
import type { DocumentAuthor } from '@/lib/db/schema/documents'
import { memberReader, type ShelfReader } from '@/lib/documents/document-reader'
import { asRead, type CompleteLevelPage } from '@/lib/documents/repository/levels'
import type { DocumentLevelQuery } from '@/lib/documents/list-query'
import type { RevisionCandidateMatch } from '@/lib/documents/name-probe-types'
import { eraseDocument } from '@/lib/documents/forget'
import {
  findDocumentsByFilenames,
  findDocumentsByNames,
  listDocumentLevelPage,
  type DocumentNameMatchRow,
} from '@/lib/documents/repository'
import { revisionCandidatesOnShelf } from '@/lib/documents/revision-candidates'
import { requirePersonalShelfDoor } from '@/lib/documents/personal-shelf-door'
import { personalShelf, type PersonalShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { toListedDocuments, toListedLevelPage, type ListedDocument, type ListedLevelPage } from '@/lib/documents/shelf-listing'
import { uploadToShelf, type ShelfUploadInput, type UploadDocumentResult } from '@/lib/documents/shelf-upload'
import { personalShelfCollectionName } from './collection'
import { deletePersonalShelfDocumentRow, findPersonalShelfDocument } from './repository'

export interface PersonalShelfListResult extends ListedLevelPage {
  collectionName: string
  canManage: true
}

function ownShelf(session: AuthorizedSession): PersonalShelf {
  requirePersonalShelfDoor(session)
  return personalShelf(session.userId)
}
const ownReader = (session: AuthorizedSession): ShelfReader => memberReader(session.userId)

export async function listPersonalShelf(
  session: AuthorizedSession,
  options: { authoredBy?: DocumentAuthor; includeArchived?: boolean; level: DocumentLevelQuery },
  complete: CompleteLevelPage = asRead,
): Promise<PersonalShelfListResult> {
  const reader = ownReader(session)
  const shelf = ownShelf(session)
  const page = await listDocumentLevelPage(shelf, session.organizationId, { ...options, reader })
  return {
    ...(await toListedLevelPage(session, await complete(page, shelf, session.organizationId, { ...options, reader }), reader)),
    collectionName: personalShelfCollectionName(session.organizationId, session.userId),
    canManage: true,
  }
}

export async function resolvePersonalShelfDocumentsByName(
  session: AuthorizedSession,
  filenames: readonly string[],
): Promise<ListedDocument[]> {
  const reader = ownReader(session)
  const rows = await findDocumentsByFilenames(ownShelf(session), session.organizationId, filenames, { reader })
  return toListedDocuments(session, rows, reader)
}

export function probePersonalShelfDocumentNames(
  session: AuthorizedSession,
  names: readonly string[],
): Promise<DocumentNameMatchRow[]> {
  return findDocumentsByNames(ownShelf(session), session.organizationId, names, { reader: ownReader(session) })
}

export function probePersonalShelfRevisionCandidates(
  session: AuthorizedSession,
  names: readonly string[],
): Promise<RevisionCandidateMatch[]> {
  return revisionCandidatesOnShelf(ownShelf(session), session.organizationId, names, { reader: ownReader(session) })
}

export interface PersonalShelfUploadInput extends Omit<ShelfUploadInput, 'file' | 'folderId'> {
  folderId?: string | null
}

export function uploadToPersonalShelf(
  session: AuthorizedSession,
  file: File,
  request: Request,
  { folderId = null, ...input }: PersonalShelfUploadInput,
): Promise<UploadDocumentResult> {
  return uploadToShelf(session, ownShelf(session), { ...input, file, folderId }, request)
}

export async function deletePersonalShelfDocument(
  session: AuthorizedSession,
  documentId: string,
  request?: Request,
): Promise<void> {
  const doc = await findPersonalShelfDocument(documentId, session.organizationId, session.userId, ownReader(session))
  if (!doc) throw new NotFoundError()
  await assertNoActiveHold(session.organizationId, 'document', documentId)

  await eraseDocument(doc.id, session.organizationId, (tx) =>
    deletePersonalShelfDocumentRow(documentId, session.organizationId, session.userId, tx),
  )
  publishShelfChanged(session.organizationId, ownShelf(session))

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'personal_shelf.document.deleted',
    targetType: 'document',
    targetId: documentId,
    request,
  })
}
