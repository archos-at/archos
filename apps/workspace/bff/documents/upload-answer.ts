import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { memberReader } from './document-reader'
import { isDocumentStatus, type DocumentStatus } from './document-status'
import { findDocumentInOrg } from './repository'

export async function answeredStatusOf(session: AuthorizedSession, documentId: string): Promise<DocumentStatus> {
  const row = await findDocumentInOrg(documentId, session.organizationId, memberReader(session.userId))
  return row && isDocumentStatus(row.status) ? row.status : 'uploaded'
}
