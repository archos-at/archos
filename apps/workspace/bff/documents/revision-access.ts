import 'server-only'
import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from './access'
import { hasPassedScreening } from './document-reader'

export async function loadForRevisions(session: AuthorizedSession, documentId: string, intent: 'read' | 'write'): Promise<Document> {
  const doc = await getAccessibleDocument(session, documentId, intent)
  if (!hasPassedScreening(doc)) throw new NotFoundError()
  if (doc.scope === 'session') throw new BadRequestError('A chat attachment has no Fassungen', { reason: 'session_document' })
  if (doc.lifecycle !== 'active') throw new BadRequestError('An archived document has no Fassungen', { reason: 'archived' })
  return doc
}
