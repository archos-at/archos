import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import type { DocumentReader } from './document-reader'
import { readCollectionDocuments } from './revision-link-names'
import { EMPTY_REVISION_LINKS, type NewestRevision, type RevisionLinks, type RevisionRef } from './revision-links'
import { loadRevisionLinks, visibleRefs, type RevisionLinksSubject } from './revision-links-loader'
import { collectionRevisions, type CollectionRevisions } from './revision-series-links'
import { shelfProjectId, shelfScope, type DocumentShelf } from './shelf'

type Listed = Pick<RevisionLinksSubject, 'id' | 'collectionName'> & { authoredBy: string }

/** The newest state of the sheet each document belongs to, for the reads that show whether it is the current one. */
export async function newestRevisions(
  session: AuthorizedSession,
  documents: readonly Listed[],
  readerOf: () => DocumentReader | Promise<DocumentReader>,
): Promise<Map<string, NewestRevision>> {
  const found = new Map<string, NewestRevision>()
  const byCollection = Map.groupBy(
    documents.filter((document) => document.authoredBy === 'user'),
    (document) => document.collectionName,
  )
  await Promise.all(
    [...byCollection].map(async ([collectionName, sheets]) => {
      const collection = await readCollectionDocuments(collectionName)
      if (!collection) return
      const revisions = collectionRevisions(collection)
      const newer = new Set(sheets.flatMap(({ id }) => revisions.newestOf(id).map((step) => step.id)))
      if (newer.size === 0) return
      const lookup = await visibleRefs(session, collectionName, [...newer], await readerOf())
      for (const { id } of sheets) {
        const newest = newestFor(id, revisions, lookup)
        if (newest) found.set(id, newest)
      }
    }),
  )
  return found
}

export async function loadShownRevisionLinks(
  session: AuthorizedSession,
  documents: readonly RevisionLinksSubject[],
  reader: DocumentReader,
  options: { fresh?: boolean } = {},
): Promise<Map<string, RevisionLinks>> {
  const links = await loadRevisionLinks(session, documents, reader, options)
  for (const [id, newest] of await newestRevisions(session, documents, () => reader)) {
    links.set(id, { ...(links.get(id) ?? EMPTY_REVISION_LINKS), newest })
  }
  return links
}

export async function withNewestRevision<T extends Listed & { revision?: RevisionLinks | null }>(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  documents: readonly T[],
): Promise<T[]> {
  const found = await newestRevisions(session, documents, () =>
    shelfReaderFor(session, { scope: shelfScope(shelf), projectId: shelfProjectId(shelf) }),
  )
  return documents.map((document) => {
    const newest = found.get(document.id)
    return newest ? { ...document, revision: { ...(document.revision ?? EMPTY_REVISION_LINKS), newest } } : document
  })
}

/** A newer state the reader may not see is passed over, and nothing says that it is there. */
function newestFor(documentId: string, revisions: CollectionRevisions, lookup: (reference: string) => RevisionRef | null): NewestRevision | null {
  const seen = revisions.newestOf(documentId).flatMap((step, at) => {
    const ref = lookup(step.id)
    return ref ? [{ ref, step, steps: at + 1 }] : []
  })
  const last = seen.at(-1)
  if (!last) return null
  const { confirmed, doubted } = last.step
  return {
    id: last.ref.id,
    filename: last.ref.filename,
    index: revisions.indexOf(last.ref.id),
    standing: confirmed ? 'confirmed' : doubted ? 'unclear' : 'open',
    steps: last.steps,
  }
}
