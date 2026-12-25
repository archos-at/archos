import 'server-only'
import { requireFolderWrite } from '@/lib/authz/folder-access'
import { recordAuditEvent } from '@/lib/audit/service'
import { filedInOf } from '@/lib/audit/document-names'
import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import { ALLOWED_TAGS, MAX_TOPICS, MAX_TOPIC_LENGTH } from './tag-vocabulary'
import { deleteAssignmentsForResource } from '@/lib/assignments/repository'
import { purgeResourceCollaboration } from '@/lib/collaboration/cleanup'
import { assertNoActiveHold } from '@/lib/compliance/holds'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { documentShelf } from './shelf'
import { publishShelfChanged } from './shelf-live'
import { publishNameChanged } from './standing-live'
import {
  deleteShelfDocumentRow,
  findFreeDocumentName,
  setDocumentDisplayNameInFolder,
  type DocumentNamePlace,
  type LiveDocumentNameHolder,
} from './repository'
import { RenameConflictError, nameConflictWith } from './name-conflict'
import { refuseUnseenHolder } from './name-holder'
import { documentDisplayName, validateDocumentName } from './display-name'
import { isPage } from '@/lib/pages/page-document'
import { findDocumentForSession, getAccessibleDocument } from './access'
import { eraseDocument } from './forget'
import { declareOrLeaveToReconcile } from './declare-changed'
import { refreshSearchRows } from '@/lib/search/refresh-rows'
import { setPersonTags } from './repository/person-facts'

function uniqueTopics(topics: string[]): string[] {
  const seen = new Set<string>()
  return topics.map((topic) => topic.trim()).filter((topic) => {
    const key = topic.toLocaleLowerCase('de')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export async function updateDocumentTags(
  session: AuthorizedSession,
  documentId: string,
  requestedTags: string[],
  requestedTopics?: string[]
): Promise<{ id: string; tags: string[]; topics?: string[] }> {
  const doc = await getAccessibleDocument(session, documentId, 'write')
  const tags = [...new Set(requestedTags)]
  const topics = requestedTopics && uniqueTopics(requestedTopics)

  const offending = tags.filter((tag) => !ALLOWED_TAGS.has(tag))
  if (offending.length > 0) {
    throw new BadRequestError('Tags outside the controlled vocabulary are not allowed', {
      invalidTags: offending,
    })
  }
  if (topics && (topics.length > MAX_TOPICS || topics.some((t) => t.length < 1 || t.length > MAX_TOPIC_LENGTH))) {
    throw new BadRequestError(`Topics must be at most ${MAX_TOPICS} keywords of 1 to ${MAX_TOPIC_LENGTH} characters`)
  }

  await setPersonTags(session.organizationId, doc.id, tags, topics)
  await declareOrLeaveToReconcile(session.organizationId, [doc.id], 'tags')
  await refreshSearchRows(session.organizationId, [doc])
  return topics === undefined ? { id: doc.id, tags } : { id: doc.id, tags, topics }
}

const NAMING_ATTEMPTS = 4

async function showUnder(session: AuthorizedSession, doc: Document, place: DocumentNamePlace, wanted: string, onConflict?: 'keep_both'): Promise<string | null> {
  const { organizationId } = session
  let name = wanted
  for (let attempt = 1; ; attempt += 1) {
    const displayName = name === doc.filename ? null : name
    const holder = await setDocumentDisplayNameInFolder(organizationId, place, doc.id, displayName, name)
    if (!holder) return displayName
    if (onConflict !== 'keep_both' || attempt === NAMING_ATTEMPTS) return refuseNameTaken(session, doc, place, holder, name)
    name = await findFreeDocumentName(organizationId, place, wanted, { excluding: doc.id })
  }
}

export async function renameDocument(
  session: AuthorizedSession,
  documentId: string,
  requestedName: string | null,
  request: Request | undefined,
  onConflict?: 'keep_both'
): Promise<{ id: string; filename: string; displayName: string | null }> {
  const doc = await getAccessibleDocument(session, documentId, 'write')

  let wanted = doc.filename
  if (requestedName !== null) {
    const validated = validateDocumentName(requestedName, { isTitle: isPage(doc) })
    if (!validated.ok) {
      throw new BadRequestError('The document name is not usable', { reason: validated.reason })
    }
    wanted = validated.value
  }
  const place: DocumentNamePlace =
    doc.folderId === null ? { folderId: null, collectionName: doc.collectionName } : { folderId: doc.folderId }
  const displayName = await showUnder(session, doc, place, wanted, onConflict)
  publishShelfChanged(session.organizationId, documentShelf(doc))
  publishNameChanged(documentId)

  await declareOrLeaveToReconcile(session.organizationId, [documentId], 'rename')

  if (doc.scope === 'personal') {
    await recordAuditEvent({
      organizationId: session.organizationId,
      actor: { userId: session.userId, email: session.email },
      action: 'personal_shelf.document.renamed',
      targetType: 'document',
      targetId: documentId,
      metadata: {},
      request,
    })
    return { id: documentId, filename: doc.filename, displayName }
  }

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action:
      doc.scope === 'office_shelf' || doc.projectId === null
        ? 'office_shelf.document.renamed'
        : 'document.renamed',
    targetType: 'document',
    targetId: documentId,
    filedIn: filedInOf(doc),
    metadata: {
      filename: doc.filename.slice(0, 200),
      previousName: documentDisplayName(doc).slice(0, 200),
      displayName: (displayName ?? doc.filename).slice(0, 200),
      collectionName: doc.collectionName,
    },
    request,
  })

  return { id: documentId, filename: doc.filename, displayName }
}

async function refuseNameTaken(
  session: AuthorizedSession,
  doc: Document,
  place: DocumentNamePlace,
  holder: LiveDocumentNameHolder,
  name: string,
): Promise<never> {
  await refuseUnseenHolder(session, holder, name)
  const suggestedName = await findFreeDocumentName(session.organizationId, place, name)
  throw new RenameConflictError(nameConflictWith(holder, name, doc.folderId, suggestedName))
}

export async function eraseShelfDocument(doc: Document, organizationId: string): Promise<void> {
  const shelf = documentShelf(doc)
  if (!shelf) throw new NotFoundError()

  await Promise.all([
    purgeResourceCollaboration('document', doc.id).catch(() => undefined),
    deleteAssignmentsForResource(organizationId, 'document', doc.id).catch(
      () => undefined
    ),
  ])

  await eraseDocument(doc.id, organizationId, (tx) => deleteShelfDocumentRow(doc.id, organizationId, shelf, tx))
  publishShelfChanged(organizationId, shelf)
}

export async function deleteDocument(
  session: AuthorizedSession,
  documentId: string,
  request?: Request
): Promise<void> {
  const doc = await findDocumentForSession(session, documentId)
  if (doc?.scope === 'office_shelf') {
    const { deleteOfficeShelfDocument } = await import('@/lib/office-shelf/service')
    await deleteOfficeShelfDocument(session, documentId, request)
    return
  }
  if (doc?.scope === 'personal') {
    const { deletePersonalShelfDocument } = await import('@/lib/personal-shelf/service')
    await deletePersonalShelfDocument(session, documentId, request)
    return
  }
  if (!doc || doc.scope !== 'project' || doc.projectId === null) throw new NotFoundError()

  await requireFolderWrite(session, doc.projectId, [doc.folderId])
  await assertNoActiveHold(session.organizationId, 'document', documentId)

  await eraseShelfDocument(doc, session.organizationId)

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'document.deleted',
    targetType: 'document',
    targetId: documentId,
    filedIn: filedInOf(doc),
    metadata: {
      projectId: doc.projectId,
      filename: doc.filename.slice(0, 200),
      collectionName: doc.collectionName,
    },
    request,
  })
}
