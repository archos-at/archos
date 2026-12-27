import { createDocumentLookup, type LookedUp } from './document-lookup'
import { createDocumentByNameClient, type ResolvedDocumentRow } from './document-lookup-client'
import { documentNameMatchKey } from '@/lib/documents/name-match'

export type NamedDocuments = LookedUp<ResolvedDocumentRow[]>

const lookup = createDocumentLookup<ResolvedDocumentRow[]>({
  createClient: createDocumentByNameClient,
  keyOf: documentNameMatchKey,
  keyOfRow: (row) => documentNameMatchKey(row.filename),
  pick: (rows) => rows,
})

export const resolveDocumentsByName = lookup.resolve
export const resetDocumentsByNameCache = lookup.reset
export const setDocumentsByNameFetch = lookup.setFetch
