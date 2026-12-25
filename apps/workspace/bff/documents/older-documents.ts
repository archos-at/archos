import 'server-only'
import { isUuid } from '@/lib/ids'
import { documentNameKey } from './name-match'
import { listDocumentPlacements, listShelfCollections, type DocumentPlacement, type ShelfReadFilters } from './repository'
import { readReplacements, type Replacement } from './revision-link-names'
import type { DocumentShelf } from './shelf'

/** How long a count waits for the document service: without its answer every version counts. */
export const LINKS_WAIT_MS = 300

function within<T>(limitMs: number, read: Promise<T>, otherwise: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(resolve, limitMs, otherwise)
  })
  return Promise.race([read, late]).finally(() => clearTimeout(timer))
}

const referenceKey = (reference: string): string => (isUuid(reference) ? reference : documentNameKey(reference))

export function replacedInTheirFolder(replacements: readonly Replacement[], placements: readonly DocumentPlacement[]): string[] {
  const placed = new Map(placements.flatMap((placement) => [
    [documentNameKey(placement.filename), placement],
    [placement.id, placement],
  ]))
  return replacements.flatMap(({ older, newer }) => {
    const from = placed.get(referenceKey(older))
    const to = placed.get(referenceKey(newer))
    return from && to && from.id !== to.id && from.folderId === to.folderId ? [from.id] : []
  })
}

export async function olderDocumentIds(shelf: DocumentShelf, organizationId: string, filters: ShelfReadFilters): Promise<string[]> {
  const collections = await listShelfCollections(shelf, organizationId, filters)
  const known = await Promise.all(collections.map(async (name) => ({ name, replacements: await within(LINKS_WAIT_MS, readReplacements(name), []) })))
  const references = known.flatMap(({ replacements }) => replacements.flatMap(({ older, newer }) => [older, newer]))
  if (references.length === 0) return []
  const placements = await listDocumentPlacements(shelf, organizationId, [...new Set(references)], filters)
  return known.flatMap(({ name, replacements }) =>
    replacedInTheirFolder(replacements, placements.filter((placement) => placement.collectionName === name)),
  )
}
