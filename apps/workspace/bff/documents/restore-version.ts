import 'server-only'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { documentShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { getAccessibleDocument } from './access'
import { fileOf } from './file-of'
import { findDocumentVersionTransition, type DocumentVersionTransition } from './lifecycle-types'
import { currentTitleBlock } from './revision-title-block'
import { listIssuedRevisions } from './sheet-revisions-repository'
import type { OlderTitleBlock } from './sheet-revisions-wire'
import { hasReading, isOlderTitleBlock } from './title-block-reading'
import { OpenVersionExistsError } from './unique-conflicts'
import { runEffects } from './version-effects'
import { findDocumentVersion, findOpenVersion, insertDocumentVersion } from './version-repository'
import { assertActor, requireTransitionPermission } from './version-transition-rules'

const SIGNED_OFF: ReadonlySet<string> = new Set(['published', 'superseded'])

const OPEN_DRAFT = 'open-draft'

export const isOpenDraftRefusal = (error: unknown): boolean =>
  error instanceof ConflictError && (error.details as { reason?: unknown } | undefined)?.reason === OPEN_DRAFT

function openDraftRefusal(open: Pick<DocumentVersion, 'id' | 'versionNumber'>): ConflictError {
  return new ConflictError(`Version ${open.versionNumber} is already open as a draft; withdraw or discard it first`, {
    reason: OPEN_DRAFT,
    versionId: open.id,
    versionNumber: open.versionNumber,
  })
}

export interface RestoreOptions {
  request?: Request
  actingHuman?: boolean
}

export async function requireVersionToRestore(
  session: AuthorizedSession,
  document: Document,
  versionId: string,
  options: RestoreOptions,
): Promise<{ source: DocumentVersion; transition: DocumentVersionTransition }> {
  const source = await findDocumentVersion(versionId, document.id, session.organizationId)
  if (!source) throw new NotFoundError('Version not found')
  if (!SIGNED_OFF.has(source.state)) {
    throw new ConflictError('Only a signed-off version can be restored', { reason: 'not-signed-off', state: source.state })
  }
  const transition = findDocumentVersionTransition(null, 'none', 'restore')
  if (!transition) throw new ConflictError('No transition restores a version')
  assertActor(source, null, transition, { actingHuman: options.actingHuman })
  await requireTransitionPermission(session, document, transition)
  return { source, transition }
}

export async function restoreDocumentVersion(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
  options: RestoreOptions = {},
): Promise<DocumentVersion> {
  const document = await getAccessibleDocument(session, documentId, 'write')
  const { source, transition } = await requireVersionToRestore(session, document, versionId, options)
  if (source.id === document.publishedVersionId) {
    throw new ConflictError('This version is already the current one', { reason: 'already-current' })
  }
  const open = await findOpenVersion(documentId, session.organizationId)
  if (open) throw openDraftRefusal(open)

  const version = await insertDocumentVersion({
    organizationId: session.organizationId,
    documentId,
    projectId: document.projectId,
    state: 'draft',
    origin: 'draft',
    fileId: fileOf(source),
    contentType: source.contentType,
    fileSize: source.fileSize,
    contentHash: source.contentHash,
    screenedHash: source.screenedHash,
    titleBlockCode: source.titleBlockCode,
    titleBlockIssuedOn: source.titleBlockIssuedOn,
    createdBy: session.userId,
    createdByActor: 'human',
    baseVersionId: document.publishedVersionId,
    restoredFromVersionId: source.id,
  }).catch(async (error: unknown) => {
    if (!(error instanceof OpenVersionExistsError)) throw error
    const winner = await findOpenVersion(documentId, session.organizationId)
    throw winner ? openDraftRefusal(winner) : error
  })
  publishShelfChanged(session.organizationId, documentShelf(document))

  await runEffects({ session, document, version, previous: null, transition, input: { request: options.request } })
  return version
}

export async function olderRestoredTitleBlock(
  session: AuthorizedSession,
  document: Document,
  draft: Pick<DocumentVersion, 'titleBlockCode' | 'titleBlockIssuedOn'>,
): Promise<OlderTitleBlock | null> {
  const reading = { code: draft.titleBlockCode, issuedOn: draft.titleBlockIssuedOn }
  if (!hasReading(reading)) return null
  const { row, reading: current } = await currentTitleBlock(
    session,
    document,
    await listIssuedRevisions(session.organizationId, document.id),
  )
  if (!hasReading(current) || !isOlderTitleBlock(reading, current)) return null
  return { reason: 'older_title_block', file: reading, current: { ...current, number: row?.versionNumber ?? null } }
}
