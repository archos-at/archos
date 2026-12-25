import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireMayFileFrom, type ConversationOrigin } from '@/lib/conversations/restricted-egress'
import type { Document } from '@/lib/db/schema/documents'
import { findProjectInOrg } from '@/lib/projects/repository'

export async function requireMayWriteFromConversation(
  session: AuthorizedSession,
  document: Pick<Document, 'projectId' | 'collectionName' | 'folderId'>,
  origin: ConversationOrigin,
): Promise<void> {
  const project = document.projectId ? await findProjectInOrg(document.projectId, session.organizationId) : null
  await requireMayFileFrom(origin, {
    organizationId: session.organizationId,
    projectId: project ? project.id : null,
    projectCollection: project?.collectionName ?? document.collectionName,
    folderId: document.folderId,
  })
}
