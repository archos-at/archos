import 'server-only'
import { filesStatesOf } from '@/lib/files/states'
import { isSearchable, metadataOfLearned, supersededOf } from '@/lib/files/learned'
import { documentShelf, shelfKey, type DocumentShelf } from '@/lib/documents/shelf'
import { projectReadings, type DocumentReading } from './facets-projector'
import { markShelvesStale, type ProjectionDocument } from './facets-repository'

export interface SearchRowDocument extends ProjectionDocument {
  scope?: string
  projectId: string | null
  ownerUserId: string | null
}

export async function projectDocuments(organizationId: string, docs: readonly ProjectionDocument[]): Promise<number> {
  if (docs.length === 0) return 0
  const told = await filesStatesOf(organizationId, docs.map((document) => document.id))
  const readings: DocumentReading[] = told.flatMap((document) =>
    isSearchable(document) ? [{ documentId: document.id, metadata: metadataOfLearned(document), superseded: supersededOf(document) }] : []
  )
  return projectReadings(organizationId, readings)
}

export async function refreshSearchRows(organizationId: string, docs: readonly SearchRowDocument[]): Promise<void> {
  if (docs.length === 0) return
  try {
    await projectDocuments(organizationId, docs)
  } catch (error) {
    console.warn('[search] refreshing the search rows of edited documents failed', error)
    await markShelvesStale(organizationId, shelvesOf(docs)).catch((staleError: unknown) =>
      console.warn('[search] could not mark the shelves stale', staleError)
    )
  }
}

function shelvesOf(docs: readonly SearchRowDocument[]): DocumentShelf[] {
  const shelves = new Map<string, DocumentShelf>()
  for (const doc of docs) {
    const shelf = documentShelf(doc)
    if (shelf) shelves.set(shelfKey(shelf), shelf)
  }
  return [...shelves.values()]
}
