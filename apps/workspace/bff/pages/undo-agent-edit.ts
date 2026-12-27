import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { getAccessibleDocument } from '@/lib/documents/access'
import { draftWriter } from '@/lib/documents/draft-writer'
import { fileOf } from '@/lib/documents/file-of'
import { transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { restoreDocumentVersion } from '@/lib/documents/restore-version'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { startedDraft } from './draft-version'
import type { DecidePageEdit, PageSaved } from './page-wire'
import { recordPageEdit } from './repository'
import { holdsOn } from './screening'
import { announceContent, followFrom, lastEditShown, refusedAs, requirePageToWrite, standingRefusal, textChanged } from './service'
import { settlesAfter } from './settle'
import { agentEditOf, readWorkingCopy, storedText, workingCopyOf, type WorkingCopy } from './working-copy'

const CHANGED = { reason: 'edit-changed' }

async function versionToShow(working: WorkingCopy, asked: DecidePageEdit): Promise<DocumentVersion> {
  if (asked.act === 'undo') {
    const edit = await agentEditOf(working)
    if (edit?.before) return edit.before
    throw new ConflictError('There is no edit of the agent to undo on this page', { reason: 'nothing-open' })
  }
  const { document, draft, published } = working
  const isUndone = draft ? draft.createdByActor === 'human' && draft.restoredFromVersionId !== null : published?.createdByActor === 'human'
  if (!isUndone) throw new ConflictError('No edit of the agent was undone here', { reason: 'nothing-open' })
  const taken = await findDocumentVersion(asked.versionId, document.id, document.organizationId)
  if (taken?.createdByActor !== 'agent') throw new NotFoundError('The agent made no such edit on this page')
  return taken
}

async function agentEditAgain(session: AuthorizedSession, working: WorkingCopy, taken: DocumentVersion, request: Request): Promise<void> {
  const { fileId, fileSize, contentHash, contentType, createdBy, createdInConversationId } = taken
  const bytes = { fileId, fileSize, contentHash, contentType, screenedHash: null }
  const again = await startedDraft(session, working, bytes, { createdBy, createdByActor: 'agent', createdInConversationId }, request)
  if (!again) throw new ConflictError('The page changed since you read it', CHANGED)
}

/** Takes the agent's edits back to the text before them, or brings an undone one back, whether it had settled or not. */
export async function decidePageEdit(session: AuthorizedSession, documentId: string, asked: DecidePageEdit, request: Request): Promise<PageSaved> {
  const writer = await draftWriter()
  if (writer.by !== 'person') throw new ForbiddenError('Whether an edit of the page stays is a person’s decision', { reason: 'person-decides' })
  const document = await requirePageToWrite(session, documentId, writer)
  const { organizationId } = session
  const { working, shown, text, follow } = await readWorkingCopy(document, async (read) => {
    const refusal = standingRefusal(read, writer)
    if (refusal) throw refusedAs(refusal)
    if (read.contentHash !== asked.ifMatch) throw new ConflictError('The page changed since you read it', CHANGED)
    const version = await versionToShow(read, asked)
    const [words, following] = await Promise.all([storedText(organizationId, fileOf(version)), followFrom(read)])
    return { working: read, shown: version, text: words, follow: following }
  })
  const isCurrent = shown.id === working.published?.id
  const held = isCurrent ? [] : await holdsOn(organizationId, text)
  if (working.draft) await transitionDocumentVersion(session, documentId, working.draft.id, 'discard', { ifMatch: asked.ifMatch, request })
  await recordPageEdit({
    documentId,
    organizationId,
    editedBy: session.userId,
    settlesAt: isCurrent || held.length > 0 ? null : settlesAfter(new Date()),
    held: held.length > 0 ? held : null,
  })
  if (!isCurrent && asked.act === 'undo') await restoreDocumentVersion(session, documentId, shown.id, { request })
  if (!isCurrent && asked.act === 'bring_back') await agentEditAgain(session, working, shown, request)

  await textChanged(document, text, follow)
  const after = await workingCopyOf(await getAccessibleDocument(session, documentId, 'read'))
  announceContent(session, documentId, after.contentHash, false)
  return { id: documentId, contentHash: after.contentHash, standing: after.standing, held, draftVersionId: after.draft?.id ?? null, ...(await lastEditShown(document, after.page)) }
}
