import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import { memberReader } from '@/lib/documents/visibility'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { findSortableVersion, replaceSymbolSorting } from './repository'
import type { StoreSymbolSortingRequest, StoreSymbolSortingResponse } from './wire'

export async function storeSymbolSorting(
  context: VerifiedRequestContext,
  input: StoreSymbolSortingRequest
): Promise<StoreSymbolSortingResponse> {
  const { organizationId } = context
  const found = await findSortableVersion(organizationId, input.documentId, input.versionId, memberReader(context.userId))
  if (!found || !context.collectionScope.includes(found.collectionName)) throw new NotFoundError('Document not found')
  await replaceSymbolSorting(
    { organizationId, documentId: input.documentId, versionId: input.versionId, page: input.page },
    { kinds: input.kinds, groups: input.groups }
  )
  return { stored: true, kinds: input.kinds.length, groups: input.groups.length }
}
