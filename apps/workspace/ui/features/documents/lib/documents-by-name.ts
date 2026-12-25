import { createDocumentByNameClient } from '@/lib/documents/by-name-client'
import { createDocumentLookup, type FoundDocuments } from './document-lookup'

export type NamedDocuments = FoundDocuments

export const documentNameLookupKey = (name: string): string => name.normalize('NFC').trim().toLowerCase()

const lookup = createDocumentLookup({
  createClient: createDocumentByNameClient,
  keyOf: (row) => documentNameLookupKey(row.filename),
})

export const resetDocumentsByNameCache = lookup.reset

export const setDocumentsByNameFetch = lookup.setFetch

export async function resolveDocumentsByName(
  projectId: string | null,
  names: readonly string[]
): Promise<Map<string, NamedDocuments>> {
  const entries = await Promise.all(
    [...new Set(names.map((name) => name.trim()).filter(Boolean))].map(async (name) => {
      const key = documentNameLookupKey(name)
      return [key, await lookup.find(projectId, key, name)] as const
    })
  )
  return new Map(entries)
}
