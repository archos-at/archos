import { createDocumentByIdClient } from '@/lib/documents/by-id-client'
import type { ResolvedDocumentRow } from '@/lib/documents/by-name-client'
import { isUuidString } from '@/lib/ids'
import { createDocumentLookup } from './lib/document-lookup'

export interface IdentifiedDocument {
  project: ResolvedDocumentRow | null
  officeShelf: ResolvedDocumentRow | null
  error: boolean
}

const NOT_ASKED: IdentifiedDocument = { project: null, officeShelf: null, error: false }

const lookup = createDocumentLookup({ createClient: createDocumentByIdClient, keyOf: (row) => row.id })

export const resetDocumentsByIdCache = lookup.reset

export const setDocumentsByIdFetch = lookup.setFetch

export async function resolveDocumentsById(
  projectId: string | null,
  ids: readonly string[]
): Promise<Map<string, IdentifiedDocument>> {
  const entries = await Promise.all(
    [...new Set(ids.map((id) => id.trim()).filter(Boolean))].map(async (id) => {
      if (!isUuidString(id)) return [id, NOT_ASKED] as const
      const { project, officeShelf, error } = await lookup.find(projectId, id, id)
      return [id, { project: project[0] ?? null, officeShelf: officeShelf[0] ?? null, error }] as const
    })
  )
  return new Map(entries)
}
