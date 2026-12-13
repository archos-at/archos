import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { filedInOf } from '@/lib/audit/document-names'
import { recordAuditEvent } from '@/lib/audit/service'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getAccessibleDocument } from './access'
import { declareOrLeaveToReconcile } from './declare-changed'
import { documentShelf } from './shelf'
import { publishShelfChanged } from './shelf-live'
import { setDocumentLifecycle } from './version-repository'

export interface UnarchiveDocumentResult {
  documentId: string
  lifecycle: 'active'
  ingest: 'queued' | 'held' | 'failed' | 'unchanged'
}

export async function unarchiveDocument(
  session: AuthorizedSession,
  documentId: string,
  request?: Request,
): Promise<UnarchiveDocumentResult> {
  const document = await getAccessibleDocument(session, documentId, 'write')
  if (document.projectId) {
    await requireProjectAccess(session, document.projectId, ['project:documents:write', 'project:edit'])
  }
  if (document.lifecycle !== 'archived') return { documentId, lifecycle: 'active', ingest: 'unchanged' }
  await setDocumentLifecycle(documentId, session.organizationId, 'active')
  publishShelfChanged(session.organizationId, documentShelf(document))
  const declared = await declareOrLeaveToReconcile(session.organizationId, [documentId], 'unarchive')
  const ingest = document.status === 'quarantined' ? 'held' : declared ? 'queued' : 'failed'
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'document.unarchived',
    targetType: 'document',
    targetId: documentId,
    filedIn: filedInOf(document),
    metadata: {
      projectId: document.projectId ?? '',
      filename: document.filename.slice(0, 200),
      collectionName: document.collectionName,
      ingest,
    },
    request,
  })
  return { documentId, lifecycle: 'active', ingest }
}
