import { createDocumentByNameClient, type ResolvedDocumentRow } from '@/lib/documents/by-name-client'
import { createDocumentLookup, type LookedUp } from './document-lookup'

export type NamedDocuments = LookedUp<ResolvedDocumentRow[]>

export const documentNameLookupKey = (name: string): string => name.normalize('NFC').trim().toLowerCase()

const lookup = createDocumentLookup<ResolvedDocumentRow[]>({
  createClient: createDocumentByNameClient,
  keyOf: documentNameLookupKey,
  keyOfRow: (row) => documentNameLookupKey(row.filename),
  pick: (rows) => rows,
})

export const resolveDocumentsByName = lookup.resolve
export const resetDocumentsByNameCache = lookup.reset
export const setDocumentsByNameFetch = lookup.setFetch
