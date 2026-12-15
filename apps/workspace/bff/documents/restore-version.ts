import 'server-only'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { documentShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { getAccessibleDocument } from './access'
import { fileOf } from './file-of'
import { findDocumentVersionTransition } from './lifecycle-types'
import { currentTitleBlock } from './revision-title-block'
import { listIssuedRevisions } from './sheet-revisions-repository'
import type { OlderTitleBlock } from './sheet-revisions-wire'
import { hasReading, isOlderTitleBlock } from './title-block-reading'
import { OpenVersionExistsError } from './unique-conflicts'
import { runEffects } from './version-effects'
import { findDocumentVersion, findOpenVersion, insertDocumentVersion } from './version-repository'
import { assertActor, requireTransitionPermission } from './version-transition-rules'

const SIGNED_OFF: ReadonlySet<string> = new Set(['published', 'superseded'])

function openDraftRefusal(open: Pick<DocumentVersion, 'id' | 'versionNumber'>): ConflictError {
  return new ConflictError(`Version ${open.versionNumber} is already open as a draft; withdraw or discard it first`, {
    reason: 'open-draft',
    versionId: open.id,
    versionNumber: open.versionNumber,
  })
}

/**
 * Restore: a new draft carrying the bytes of a signed-off version K, based on
 * the current version. It becomes current only as any draft does, by filing
 * or approval, and then a title block older than the current one waits for a yes.
 */
export async function restoreDocumentVersion(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
  request?: Request,
): Promise<DocumentVersion> {
  const document = await getAccessibleDocument(session, documentId, 'write')
  const source = await findDocumentVersion(versionId, documentId, session.organizationId)
  if (!source) throw new NotFoundError('Version not found')
  if (!SIGNED_OFF.has(source.state)) {
    throw new ConflictError('Only a signed-off version can be restored', { reason: 'not-signed-off', state: source.state })
  }
  if (source.id === document.publishedVersionId) {
    throw new ConflictError('This version is already the current one', { reason: 'already-current' })
  }
  const transition = findDocumentVersionTransition(null, 'none', 'restore')
  if (!transition) throw new ConflictError('No transition restores a version')
  assertActor(source, null, transition, { actingHuman: true })
  await requireTransitionPermission(session, document, transition)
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

  await runEffects({ session, document, version, previous: null, transition, input: { request } })
  return version
}

/** A restored draft whose title block reads older than the current version's: what its publish must ask about. */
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
