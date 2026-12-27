import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { documentTitle } from '@/lib/documents/display-name'
import { memberReader } from '@/lib/documents/document-reader'
import { resolvePeople } from '@/lib/sharing/directory'
import { isPage, type PageFacts } from './page-document'
import type { PageShelfFacts } from './shelf-facts-wire'
import { listPagesAmong, listParentsOnShelf, type PageOnShelf } from './repository'

type ParentPage = NonNullable<PageShelfFacts['parent']>

async function readableParentsOf(session: AuthorizedSession, rows: readonly PageOnShelf[]): Promise<Map<string, ParentPage>> {
  const nested = rows.filter(({ parentDocumentId }) => parentDocumentId !== null).map(({ documentId }) => documentId)
  const parents = await listParentsOnShelf(nested, session.organizationId, memberReader(session.userId))
  const projectIds = [...new Set(parents.flatMap(({ projectId }) => projectId ?? []))]
  const hidden = new Set((await Promise.all(projectIds.map((projectId) => getHiddenFolderIds(session, projectId)))).flat())
  return new Map(
    parents.filter(({ folderId }) => folderId === null || !hidden.has(folderId)).map((parent) => [parent.id, { id: parent.id, title: documentTitle(parent) }]),
  )
}

/** Who wrote last in each page of a listing, when, and the page it lies in; a file that is no page is not in it. */
export async function pageFactsOf(session: AuthorizedSession, documents: readonly (PageFacts & { id: string })[]): Promise<Map<string, PageShelfFacts>> {
  const rows = await listPagesAmong(documents.filter(isPage).map(({ id }) => id), session.organizationId)
  const [people, parents] = await Promise.all([
    resolvePeople(session.organizationId, [...new Set(rows.map(({ editedBy }) => editedBy))]),
    readableParentsOf(session, rows),
  ])
  return new Map(
    rows.map(({ documentId, parentDocumentId, editedAt, editedBy, icon }) => [
      documentId,
      { parent: (parentDocumentId && parents.get(parentDocumentId)) || null, icon, editedAt: editedAt.toISOString(), editedBy: people.get(editedBy)?.name ?? null },
    ]),
  )
}
