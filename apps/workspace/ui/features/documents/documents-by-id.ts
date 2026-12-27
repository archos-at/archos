import { createDocumentByIdClient, type ResolvedDocumentRow } from './lib/document-lookup-client'
import { isUuidString } from '@/lib/ids'
import { createDocumentLookup, type LookedUp } from './lib/document-lookup'

export type IdentifiedDocument = LookedUp<ResolvedDocumentRow | null>

const lookup = createDocumentLookup<ResolvedDocumentRow | null>({
  createClient: createDocumentByIdClient,
  keyOf: (id) => id,
  keyOfRow: (row) => row.id,
  isAskable: isUuidString,
  pick: ([row = null]) => row,
})

export const resolveDocumentsById = lookup.resolve
export const resetDocumentsByIdCache = lookup.reset
export const setDocumentsByIdFetch = lookup.setFetch
