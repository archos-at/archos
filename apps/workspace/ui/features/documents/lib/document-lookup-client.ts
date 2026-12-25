import type { DocumentWireRow } from './file-item'
import { byNameResponseSchema } from '@/lib/documents/by-name-types'
import { FILENAME_LOOKUP_MAX_NAMES } from '@/lib/documents/filename-lookup'
import { DOCUMENT_ID_LOOKUP_MAX_IDS } from '@/lib/documents/id-lookup'

export const BY_ID_PATH = '/api/documents/by-id'
export const BY_NAME_PATH = '/api/documents/by-name'

export type DocumentLookupFetch = (path: string, init?: RequestInit) => Promise<Response>

export class DocumentLookupError extends Error {
  constructor(readonly status: number) {
    super(`Document resolve failed (${status})`)
    this.name = 'DocumentLookupError'
  }
}

export type ResolvedDocumentRow = DocumentWireRow & { collectionName?: string; updatedAt?: string }

export interface DocumentLookupClient {
  project: (projectId: string, wanted: readonly string[]) => Promise<ResolvedDocumentRow[]>
  officeShelf: (wanted: readonly string[]) => Promise<ResolvedDocumentRow[]>
}

interface DocumentLookup {
  path: string
  field: 'ids' | 'names'
  max: number
}

function chunks(wanted: readonly string[], max: number): string[][] {
  const unique = [...new Set(wanted.filter((value) => value.trim().length > 0))]
  const out: string[][] = []
  for (let start = 0; start < unique.length; start += max) out.push(unique.slice(start, start + max))
  return out
}

const documentLookupClient =
  ({ path, field, max }: DocumentLookup) =>
  (run: DocumentLookupFetch = (url, init) => fetch(url, init)): DocumentLookupClient => {
    const post = async (body: Record<string, unknown>): Promise<ResolvedDocumentRow[]> => {
      let response: Response
      try {
        response = await run(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      } catch {
        throw new DocumentLookupError(0)
      }
      if (!response.ok) throw new DocumentLookupError(response.status)
      return byNameResponseSchema.parse(await response.json()).documents as unknown as ResolvedDocumentRow[]
    }
    const batched = async (wanted: readonly string[], scope: Record<string, unknown>) =>
      (await Promise.all(chunks(wanted, max).map((batch) => post({ ...scope, [field]: batch })))).flat()
    return {
      project: (projectId, wanted) => batched(wanted, { projectId }),
      officeShelf: (wanted) => batched(wanted, { scope: 'office_shelf' }),
    }
  }

export const createDocumentByIdClient = documentLookupClient({ path: BY_ID_PATH, field: 'ids', max: DOCUMENT_ID_LOOKUP_MAX_IDS })

export const createDocumentByNameClient = documentLookupClient({ path: BY_NAME_PATH, field: 'names', max: FILENAME_LOOKUP_MAX_NAMES })
