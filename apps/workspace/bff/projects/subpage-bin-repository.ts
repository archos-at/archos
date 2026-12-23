import 'server-only'
import { and, eq, inArray, isNull, notExists, sql } from 'drizzle-orm'
import type { DbExecutor } from '@/lib/db/executor'
import { executeRows } from '@/lib/db/execute-rows'
import { documents } from '@/lib/db/schema/documents'
import { pages } from '@/lib/db/schema/pages'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { documentDisplayName, fileNameOf } from '@/lib/documents/display-name'
import { findFreeDocumentName, findLiveDocumentByFilename, type DocumentNamePlace } from '@/lib/documents/repository'
import { shelfDocumentWhere, shelfDocumentsOf, shelfFoldersOf, shelfOwner, type DocumentShelf } from '@/lib/documents/shelf'
import type { SubpageHolder } from './folder-bin-queue'
import { buildFolderPath } from './folders'

export interface LivingSubpage {
  id: string
  parentId: string
  folderId: string | null
}

export async function lockPagePlaces(tx: DbExecutor, organizationId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`page_places:${organizationId}`}, 0))`)
}

/** The pages inside a page on its shelf, a parent before its children. What already lies in the bin ends its branch. */
export async function listLivingSubpages(executor: DbExecutor, shelf: DocumentShelf, organizationId: string, pageId: string): Promise<LivingSubpage[]> {
  const living = and(eq(pages.organizationId, organizationId), shelfDocumentWhere(shelf, organizationId))
  const rows = executeRows<{ id: string; parent_id: string; folder_id: string | null }>(
    await executor.execute(sql`
      WITH RECURSIVE inside AS (
        SELECT ${pages.documentId} AS id, ${pages.parentDocumentId} AS parent_id, ${documents.folderId} AS folder_id, 1 AS depth
        FROM ${pages} JOIN ${documents} ON ${documents.id} = ${pages.documentId}
        WHERE ${pages.parentDocumentId} = ${pageId}::uuid AND ${living}
        UNION ALL
        SELECT ${pages.documentId}, ${pages.parentDocumentId}, ${documents.folderId}, inside.depth + 1
        FROM ${pages} JOIN ${documents} ON ${documents.id} = ${pages.documentId} JOIN inside ON ${pages.parentDocumentId} = inside.id
        WHERE ${living}
      ) CYCLE id SET looped USING way
      SELECT id, parent_id, folder_id FROM inside WHERE NOT looped AND id <> ${pageId}::uuid ORDER BY depth, id
    `)
  )
  return rows.map((row) => ({ id: String(row.id), parentId: String(row.parent_id), folderId: row.folder_id === null ? null : String(row.folder_id) }))
}

export async function parentOfPage(executor: DbExecutor, organizationId: string, pageId: string): Promise<string | null> {
  const [row] = await executor
    .select({ parentId: pages.parentDocumentId })
    .from(pages)
    .where(and(eq(pages.documentId, pageId), eq(pages.organizationId, organizationId)))
    .limit(1)
  return row?.parentId ?? null
}

/** Moves pages from one parent to another; one that has been moved since stays where it is. */
export async function reparentPages(
  tx: DbExecutor,
  organizationId: string,
  pageIds: readonly string[],
  move: { from: string | null; to: string | null }
): Promise<void> {
  if (pageIds.length === 0) return
  await tx
    .update(pages)
    .set({ parentDocumentId: move.to })
    .where(
      and(
        eq(pages.organizationId, organizationId),
        inArray(pages.documentId, [...pageIds]),
        sql`${pages.parentDocumentId} IS NOT DISTINCT FROM ${move.from}::uuid`
      )
    )
}

export async function insertSubpageHolder(
  tx: DbExecutor,
  shelf: DocumentShelf,
  organizationId: string,
  holder: { id: string; parent: { id: string; path: string } | null }
): Promise<void> {
  await tx.insert(projectFolders).values({
    ...shelfOwner(shelf, organizationId),
    id: holder.id,
    parentId: holder.parent?.id ?? null,
    name: holder.id,
    path: buildFolderPath(holder.parent?.path ?? '', holder.id),
  })
}

export async function refileSubpages(
  tx: DbExecutor,
  shelf: DocumentShelf,
  organizationId: string,
  move: { ids: readonly string[]; from: string | null; to: string; at: Date }
): Promise<number> {
  const rows = await tx
    .update(documents)
    .set({ folderId: move.to, updatedAt: move.at })
    .where(
      and(
        shelfDocumentsOf(shelf, organizationId),
        inArray(documents.id, [...move.ids]),
        move.from === null ? isNull(documents.folderId) : eq(documents.folderId, move.from)
      )
    )
    .returning({ id: documents.id })
  return rows.length
}

async function freeNameOf(
  organizationId: string,
  place: DocumentNamePlace,
  name: string,
  options: { excluding: string; executor: DbExecutor }
): Promise<{ filename: string; displayName: string | null }> {
  const filename = await findFreeDocumentName(organizationId, place, fileNameOf(name), options)
  return { filename, displayName: fileNameOf(name) === name ? null : await findFreeDocumentName(organizationId, place, name, options) }
}

/** Files what a holder kept back into `home`, beside any namesake that came there meanwhile, and removes the holder. */
export async function emptySubpageHolder(
  tx: DbExecutor,
  shelf: DocumentShelf,
  organizationId: string,
  holder: Pick<SubpageHolder, 'id'> & { home: string | null; at: Date }
): Promise<void> {
  const kept = await tx
    .select({ id: documents.id, filename: documents.filename, displayName: documents.displayName, collectionName: documents.collectionName })
    .from(documents)
    .where(and(shelfDocumentsOf(shelf, organizationId), eq(documents.folderId, holder.id)))
    .orderBy(documents.id)
  for (const page of kept) {
    const place: DocumentNamePlace = holder.home === null ? { folderId: null, collectionName: page.collectionName } : { folderId: holder.home }
    const name = documentDisplayName(page)
    const options = { excluding: page.id, executor: tx }
    const isTaken =
      (await findLiveDocumentByFilename(organizationId, place, name, options)) ?? (await findLiveDocumentByFilename(organizationId, place, page.filename, options))
    await tx
      .update(documents)
      .set({
        folderId: holder.home,
        updatedAt: holder.at,
        ...(isTaken ? await freeNameOf(organizationId, place, name, options) : {}),
      })
      .where(and(shelfDocumentsOf(shelf, organizationId), eq(documents.id, page.id)))
  }
  await tx
    .delete(projectFolders)
    .where(
      and(
        eq(projectFolders.id, holder.id),
        shelfFoldersOf(shelf, organizationId),
        notExists(tx.select({ id: documents.id }).from(documents).where(eq(documents.folderId, holder.id)))
      )
    )
}
