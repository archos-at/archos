import 'server-only'
import { withTenant } from '@/lib/db/tenant-context'
import type { Document } from '@/lib/db/schema/documents'
import { memberReader } from '@/lib/documents/document-reader'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { isUuid } from '@/lib/ids'
import type { CallOrigin } from './call-origin'
import { ownShelfReadable } from './own-shelf'

/** The caller's own document a call names by its id, `@v3` or not. A file name names none: it may stand on several shelves. */
export async function ownDocumentNamed(origin: CallOrigin, named: unknown): Promise<Pick<Document, 'collectionName'> | null> {
  const id = typeof named === 'string' ? (named.trim().split('@', 1)[0] ?? '') : ''
  if (!isUuid(id) || !ownShelfReadable(origin)) return null
  const { organizationId, userId } = origin.principal.session
  const document = await withTenant({ organizationId, userId }, () => findDocumentInOrg(id, organizationId, memberReader(userId)))
  return document?.ownerUserId === userId ? { collectionName: document.collectionName } : null
}
