import 'server-only'
import { ConflictError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { findDocumentVersionTransition } from '@/lib/documents/lifecycle-types'
import { OpenVersionExistsError } from '@/lib/documents/unique-conflicts'
import { versionMirrorsItem } from '@/lib/documents/version-content'
import { runEffects } from '@/lib/documents/version-effects'
import { insertDocumentVersion, swapVersionContent } from '@/lib/documents/version-repository'
import { forgetFile } from '@/lib/storage/admission'
import type { WorkingCopy } from './working-copy'

export type DraftBytes = Pick<DocumentVersion, 'fileId' | 'fileSize' | 'contentHash' | 'contentType' | 'screenedHash'>
export type DraftAuthor = Pick<DocumentVersion, 'createdBy' | 'createdByActor' | 'createdInConversationId'>

/** Null where someone else opened a draft first. */
export async function startedDraft(
  session: AuthorizedSession,
  { document, published }: Pick<WorkingCopy, 'document' | 'published'>,
  bytes: DraftBytes,
  author: DraftAuthor,
  request: Request | undefined,
): Promise<DocumentVersion | null> {
  try {
    const version = await insertDocumentVersion({
      organizationId: document.organizationId,
      documentId: document.id,
      projectId: document.projectId,
      state: 'draft',
      origin: 'draft',
      ...bytes,
      ...author,
      originConversationId: author.createdInConversationId,
      baseVersionId: published?.id ?? null,
    })
    const transition = findDocumentVersionTransition(null, 'none', 'create')
    if (author.createdByActor === 'agent' && transition) {
      await runEffects({ session, document, version, previous: published, transition, input: { request, actingHuman: false } })
    }
    return version
  } catch (error) {
    if (error instanceof OpenVersionExistsError) return null
    throw error
  }
}

/** Null where the draft changed since it was read. */
export async function rewrittenDraft({ document }: Pick<WorkingCopy, 'document'>, draft: DocumentVersion, bytes: DraftBytes): Promise<DocumentVersion | null> {
  const outcome = await swapVersionContent({
    versionId: draft.id,
    documentId: document.id,
    organizationId: document.organizationId,
    expected: { state: 'draft', fileId: draft.fileId, contentHash: draft.contentHash },
    patch: bytes,
    mirrorsItem: versionMirrorsItem(document, draft),
  })
  if (!outcome.ok) return null
  if (outcome.previousFileUnnamed && draft.fileId) await forgetFile(document.organizationId, draft.fileId)
  return outcome.version
}

/** False where the draft changed since it was read. */
export async function discardedDraft(session: AuthorizedSession, draft: DocumentVersion, request: Request | undefined): Promise<boolean> {
  try {
    await transitionDocumentVersion(session, draft.documentId, draft.id, 'discard', { ifMatch: draft.contentHash, request })
    return true
  } catch (error) {
    if (error instanceof ConflictError) return false
    throw error
  }
}
