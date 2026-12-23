import 'server-only'
import { resolvePeople } from '@/lib/sharing/directory'
import { isPage, type PageFacts } from './page-document'
import type { PageShelfFacts } from './shelf-facts-wire'
import { listPagesAmong } from './repository'

/** Who wrote last in each page of a listing, and when; a file that is no page is not in it. */
export async function pageFactsOf(organizationId: string, documents: readonly (PageFacts & { id: string })[]): Promise<Map<string, PageShelfFacts>> {
  const rows = await listPagesAmong(documents.filter(isPage).map(({ id }) => id), organizationId)
  const people = await resolvePeople(organizationId, [...new Set(rows.map(({ editedBy }) => editedBy))])
  return new Map(
    rows.map(({ documentId, parentDocumentId, editedAt, editedBy, icon }) => [
      documentId,
      { parentId: parentDocumentId, icon, editedAt: editedAt.toISOString(), editedBy: people.get(editedBy)?.name ?? null },
    ]),
  )
}
