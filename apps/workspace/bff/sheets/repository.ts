import 'server-only'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentPageMap } from '@/lib/db/schema/document-page-map'
import { documents } from '@/lib/db/schema/documents'
import { outsideHiddenFolders } from '@/lib/documents/repository'
import { documentVisibleTo, internalRead, type DocumentReader } from '@/lib/documents/visibility'
import { lowerLikeJs } from '@/lib/text/sql-case'
import type { DocumentSheet, MappedPage, PageKind, SheetEntry, TitleBlockBox } from './sheet-wire'

const NOT_IN_A_DELETED_FOLDER = sql`NOT EXISTS (SELECT 1 FROM project_folders f WHERE f.id = ${documents.folderId} AND f.deleted_at IS NOT NULL)`

export async function findMappableDocument(
  organizationId: string,
  documentId: string,
  collectionName: string
): Promise<boolean> {
  const rows = await getDb()
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.organizationId, organizationId),
        eq(documents.collectionName, collectionName),
        eq(documents.scope, 'project'),
        documentVisibleTo(internalRead('ingest'))
      )
    )
    .limit(1)
  return rows.length === 1
}

export async function replacePageMap(
  organizationId: string,
  documentId: string,
  model: string,
  pages: readonly MappedPage[]
): Promise<void> {
  await getDb().transaction(async (tx) => {
    await tx
      .delete(documentPageMap)
      .where(and(eq(documentPageMap.organizationId, organizationId), eq(documentPageMap.documentId, documentId)))
    if (pages.length === 0) return
    await tx.insert(documentPageMap).values(
      pages.map((page) => ({
        organizationId,
        documentId,
        page: page.page,
        kind: page.kind,
        view: page.view,
        storey: page.storey,
        titleBlockX: page.titleBlock?.x ?? null,
        titleBlockY: page.titleBlock?.y ?? null,
        titleBlockW: page.titleBlock?.w ?? null,
        titleBlockH: page.titleBlock?.h ?? null,
        drawingNumber: page.drawingNumber,
        revisionIndex: page.revisionIndex,
        scale: page.scale,
        sources: page.sources,
        model,
      }))
    )
  })
}

export interface SheetFilter {
  organizationId: string
  projectId: string
  hiddenFolderIds: readonly string[]
  kind?: PageKind
  drawingKey?: string
  limit: number
}

export async function listProjectSheets(
  filter: SheetFilter,
  reader: DocumentReader
): Promise<Omit<SheetEntry, 'laterIndex'>[]> {
  const rows = await getDb()
    .select({
      row: documentPageMap,
      filename: documents.filename,
      displayName: documents.displayName,
    })
    .from(documentPageMap)
    .innerJoin(
      documents,
      and(eq(documents.id, documentPageMap.documentId), eq(documents.organizationId, documentPageMap.organizationId))
    )
    .where(
      and(
        eq(documentPageMap.organizationId, filter.organizationId),
        eq(documents.organizationId, filter.organizationId),
        eq(documents.projectId, filter.projectId),
        eq(documents.scope, 'project'),
        eq(documents.lifecycle, 'active'),
        NOT_IN_A_DELETED_FOLDER,
        ...outsideHiddenFolders(filter.hiddenFolderIds),
        ...(filter.kind ? [eq(documentPageMap.kind, filter.kind)] : []),
        ...(filter.drawingKey
          ? [
              sql`regexp_replace(${lowerLikeJs(documentPageMap.drawingNumber)}, '[^0-9a-zäöüß]', '', 'g') = ${filter.drawingKey}`,
            ]
          : []),
        documentVisibleTo(reader)
      )
    )
    .orderBy(
      sql`${documentPageMap.drawingNumber} IS NULL`,
      asc(documentPageMap.drawingNumber),
      asc(documents.filename),
      asc(documentPageMap.page)
    )
    .limit(filter.limit + 1)
  return rows.map(({ row, filename, displayName }) => ({
    documentId: row.documentId,
    documentName: displayName?.trim() || filename,
    page: row.page,
    kind: row.kind,
    view: row.view,
    storey: row.storey,
    titleBlock:
      row.titleBlockX !== null && row.titleBlockY !== null && row.titleBlockW !== null && row.titleBlockH !== null
        ? { x: row.titleBlockX, y: row.titleBlockY, w: row.titleBlockW, h: row.titleBlockH }
        : null,
    drawingNumber: row.drawingNumber,
    revisionIndex: row.revisionIndex,
    scale: row.scale,
    sources: row.sources ?? {},
  }))
}

export async function listDocumentSheets(
  organizationId: string,
  documentIds: readonly string[],
  reader: DocumentReader
): Promise<DocumentSheet[]> {
  if (documentIds.length === 0) return []
  return getDb()
    .select({
      documentId: documentPageMap.documentId,
      page: documentPageMap.page,
      kind: documentPageMap.kind,
      drawingNumber: documentPageMap.drawingNumber,
      revisionIndex: documentPageMap.revisionIndex,
      scale: documentPageMap.scale,
    })
    .from(documentPageMap)
    .innerJoin(
      documents,
      and(eq(documents.id, documentPageMap.documentId), eq(documents.organizationId, documentPageMap.organizationId))
    )
    .where(
      and(
        eq(documentPageMap.organizationId, organizationId),
        eq(documents.organizationId, organizationId),
        inArray(documentPageMap.documentId, [...documentIds]),
        documentVisibleTo(reader)
      )
    )
    .orderBy(asc(documentPageMap.documentId), asc(documentPageMap.page))
}

export interface TitleBlockPage {
  page: number
  titleBlock: TitleBlockBox | null
  revisionIndex: string | null
}

/** Where a document's title block sits and the index the page map read in it: the first drawing page that has one. */
export async function findTitleBlockPage(
  organizationId: string,
  documentId: string,
  reader: DocumentReader
): Promise<TitleBlockPage | null> {
  const [row] = await getDb()
    .select({
      page: documentPageMap.page,
      x: documentPageMap.titleBlockX,
      y: documentPageMap.titleBlockY,
      w: documentPageMap.titleBlockW,
      h: documentPageMap.titleBlockH,
      revisionIndex: documentPageMap.revisionIndex,
    })
    .from(documentPageMap)
    .innerJoin(
      documents,
      and(eq(documents.id, documentPageMap.documentId), eq(documents.organizationId, documentPageMap.organizationId))
    )
    .where(
      and(
        eq(documentPageMap.organizationId, organizationId),
        eq(documents.organizationId, organizationId),
        eq(documentPageMap.documentId, documentId),
        sql`(${documentPageMap.titleBlockX} IS NOT NULL OR ${documentPageMap.revisionIndex} IS NOT NULL)`,
        documentVisibleTo(reader)
      )
    )
    .orderBy(sql`${documentPageMap.titleBlockX} IS NULL`, asc(documentPageMap.page))
    .limit(1)
  if (!row) return null
  return {
    page: row.page,
    titleBlock: row.x !== null && row.y !== null && row.w !== null && row.h !== null ? { x: row.x, y: row.y, w: row.w, h: row.h } : null,
    revisionIndex: row.revisionIndex,
  }
}
