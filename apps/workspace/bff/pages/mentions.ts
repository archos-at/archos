import 'server-only'
import { newlyMentioned } from '@/lib/annotations/mentions'
import { NotFoundError } from '@/lib/api/errors'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { documentTitle } from '@/lib/documents/display-name'
import { internalRead } from '@/lib/documents/document-reader'
import { fileOf } from '@/lib/documents/file-of'
import { mayOpenDocument } from '@/lib/documents/may-open'
import { readNewestFile } from '@/lib/documents/read-newest-file'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { recipientsHoldingGroup } from '@/lib/inbox/repository'
import { emitInboxItems } from '@/lib/inbox/service'
import { reconcileMentions } from '@/lib/mentions/mention-text'
import { peopleNamedIn } from './named-people'
import { storedText } from './working-copy'

export type SettledVersion = Pick<DocumentVersion, 'id' | 'documentId' | 'organizationId' | 'baseVersionId'> & Partial<Pick<DocumentVersion, 'restoredFromVersionId'>>

async function textsBefore({ baseVersionId, restoredFromVersionId, documentId, organizationId }: SettledVersion): Promise<string[]> {
  const ids = [baseVersionId, restoredFromVersionId].filter((id) => id !== null && id !== undefined)
  const versionOf = async (id: string): Promise<DocumentVersion> => {
    const version = await findDocumentVersion(id, documentId, organizationId)
    if (!version) throw new NotFoundError('The version this one was written on is gone')
    return version
  }
  return Promise.all(
    ids.map((id) =>
      readNewestFile(
        () => versionOf(id),
        (version) => storedText(organizationId, fileOf(version)),
      ),
    ),
  )
}

export async function onPageSettled(version: SettledVersion, text: string, settledBy: string): Promise<void> {
  const { id: versionId, documentId, organizationId } = version
  await bestEffortInbox(`document.mentioned for page ${documentId}`, organizationId, async () => {
    const named = peopleNamedIn(text)
    if (named.length === 0) return
    const added = newlyMentioned(named, (await textsBefore(version)).flatMap(peopleNamedIn), settledBy)
    if (added.length === 0) return
    const page = await findDocumentInOrg(documentId, organizationId, internalRead('reloaded'))
    if (!page) return

    const mayOpen = await mayOpenDocument({ organizationId }, page, added)
    const groupKey = inboxGroupKey('document.mentioned', 'document', documentId, versionId)
    const told = await recipientsHoldingGroup(organizationId, groupKey, [...mayOpen])
    await emitInboxItems(
      named
        .filter(({ targetId }) => mayOpen.has(targetId) && !told.has(targetId))
        .map(({ targetId, excerpt }) => ({
          organizationId,
          recipientUserId: targetId,
          type: 'document.mentioned',
          resourceType: 'document',
          resourceId: documentId,
          anchorId: versionId,
          actorUserId: settledBy,
          groupKey,
          payload: { subject: documentTitle(page), excerpt, mentions: reconcileMentions(excerpt, named) },
        })),
    )
  })
}
