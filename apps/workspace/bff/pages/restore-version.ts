import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { draftWriter } from '@/lib/documents/draft-writer'
import { fileOf } from '@/lib/documents/file-of'
import { isOpenDraftRefusal, requireVersionToRestore, restoreDocumentVersion, type RestoreOptions } from '@/lib/documents/restore-version'
import { draftIsStale } from '@/lib/documents/version-standing'
import { discardedDraft } from './draft-version'
import { settlesByItself } from './page-wire'
import { recordPageEdit } from './repository'
import { holdsOn } from './screening'
import { announceContent, followFrom, isWikiPage, keptChanging, refusedAs, requirePageToWrite, standingRefusal, textChanged, WRITE_ATTEMPTS } from './service'
import { settleDraft, settlesAfter } from './settle'
import { readWorkingCopy, storedText, type WorkingCopy } from './working-copy'

export async function restoreVersion(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
  options: RestoreOptions = {},
): Promise<DocumentVersion> {
  const document = await getAccessibleDocument(session, documentId, 'write')
  if (!(await isWikiPage(document))) return restoreDocumentVersion(session, documentId, versionId, options)

  const { organizationId } = session
  const writer = await draftWriter()
  await requirePageToWrite(session, documentId, writer)
  const { source: older } = await requireVersionToRestore(session, document, versionId, options)
  const text = await storedText(organizationId, fileOf(older))
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const before = await readWorkingCopy(document, async (working) => {
      const refusal = standingRefusal(working, writer)
      if (refusal) throw refusedAs(refusal)
      const follow = await followFrom(working)
      return (await putIntoHistory(session, working, options.request)) ? { follow, hadDraft: working.draft !== null } : null
    })
    const restored = before && (await restoredOver(session, document, older, before.hadDraft, options))
    if (!restored) continue

    const isCurrent = restored.id === older.id
    const held = isCurrent ? [] : await holdsOn(organizationId, text)
    await recordPageEdit({
      documentId,
      organizationId,
      editedBy: session.userId,
      settlesAt: isCurrent || held.length > 0 ? null : settlesAfter(new Date()),
      held: held.length > 0 ? held : null,
    })
    await textChanged(document, text, before.follow)
    announceContent(session, documentId, restored.contentHash ?? '', false)
    return restored
  }
  throw keptChanging()
}

/** False where somebody saved in between. What may not become current without a person stays in the history as discarded. */
export async function putIntoHistory(session: AuthorizedSession, { document, draft, page, published, standing }: WorkingCopy, request?: Request): Promise<boolean> {
  if (!draft) return true
  if (settlesByItself(standing) && !draftIsStale(draft, published?.id ?? null)) {
    const settling = await settleDraft(document, draft, { userId: page?.editedBy ?? draft.createdBy, email: null })
    if (settling.settled || settling.held.length === 0) return settling.settled
  }
  return discardedDraft(session, draft, request)
}

/** The older version itself where it is current again once the draft is gone; null where somebody started typing again. */
async function restoredOver(
  session: AuthorizedSession,
  { id }: Document,
  older: DocumentVersion,
  hadDraft: boolean,
  options: RestoreOptions,
): Promise<DocumentVersion | null> {
  if (hadDraft && (await getAccessibleDocument(session, id, 'write')).publishedVersionId === older.id) return older
  try {
    return await restoreDocumentVersion(session, id, older.id, options)
  } catch (error) {
    if (isOpenDraftRefusal(error)) return null
    throw error
  }
}
