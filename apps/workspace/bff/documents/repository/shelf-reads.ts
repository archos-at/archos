import 'server-only'
import { and, asc, desc, eq, inArray, notInArray, or, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { isUuid } from '@/lib/ids'
import { withTenant } from '@/lib/db/tenant-context'
import { projectShelf, type DocumentShelf } from '../shelf'
import { documentNameKey, documentNameMatchKey, documentNameVariants } from '../name-match'
import { FILENAME_LOOKUP_MAX_NAMES } from '../filename-lookup'
import { DOCUMENT_ID_LOOKUP_MAX_IDS } from '../id-lookup'
import { IN_FLIGHT_DOCUMENT_STATUSES, declaredStatusesIn, type DocumentReadFamily } from '../document-status'
import { SHELF_SUMMARY_FAILED_LIMIT, SHELF_SUMMARY_FOLDER_LIMIT, type ShelfFolderTally, type ShelfSummary } from '../shelf-summary-types'
import { bimModels } from '@/lib/db/schema/bim'
import { documents } from '@/lib/db/schema/documents'
import { DOCUMENT_LIST_LIMIT, documentListColumns, type DocumentListRow, listingWhere, type ListProjectDocumentsOptions } from './list'
import { type ShelfReadFilters } from './levels'
import { retryAllowedSql } from './quarantine-and-retry'

export async function findShelfDocumentListRow(
  shelf: DocumentShelf,
  organizationId: string,
  documentId: string,
  filters: ShelfReadFilters,
): Promise<DocumentListRow | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .select(documentListColumns)
      .from(documents)
      .where(and(eq(documents.id, documentId), listingWhere(shelf, organizationId, filters)))
      .limit(1),
  )
  return row ?? null
}

export async function listShelfCollections(shelf: DocumentShelf, organizationId: string, filters: ShelfReadFilters): Promise<string[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().selectDistinct({ collectionName: documents.collectionName }).from(documents).where(listingWhere(shelf, organizationId, filters)),
  )
  return rows.map((row) => row.collectionName)
}

export type DocumentPlacement = Pick<DocumentListRow, 'id' | 'filename' | 'collectionName' | 'folderId'>

export async function listDocumentPlacements(
  shelf: DocumentShelf,
  organizationId: string,
  references: readonly string[],
  filters: ShelfReadFilters,
): Promise<DocumentPlacement[]> {
  const ids = references.filter(isUuid)
  const names = references.filter((reference) => !isUuid(reference)).flatMap(documentNameVariants)
  if (ids.length + names.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select({ id: documents.id, filename: documents.filename, collectionName: documents.collectionName, folderId: documents.folderId })
      .from(documents)
      .where(and(listingWhere(shelf, organizationId, filters), or(inArray(documents.id, ids), inArray(documents.filename, names)))),
  )
}

const leavingOut = (ids: readonly string[]): SQL | undefined => (ids.length > 0 ? notInArray(documents.id, [...ids]) : undefined)

const modelRead = (): SQL => sql`EXISTS (
  SELECT 1 FROM ${bimModels} WHERE ${bimModels.documentId} = ${documents.id} AND ${bimModels.organizationId} = ${documents.organizationId}
    AND ${bimModels.status} = 'ready' AND ${bimModels.newerVersion} IS NULL
)`
const inFlight = inArray(sql`lower(${documents.status})`, [...IN_FLIGHT_DOCUMENT_STATUSES])

function familyCount(family: Exclude<DocumentReadFamily, 'reading'>): SQL<number> {
  return sql<number>`count(*) FILTER (WHERE ${inArray(sql`lower(${documents.status})`, declaredStatusesIn(family))})`
}

const ISO_MILLISECOND_FORMAT = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'

export async function summarizeShelfFolders(
  shelf: DocumentShelf,
  organizationId: string,
  filters: ShelfReadFilters,
  leftOut: readonly string[] = [],
): Promise<ShelfFolderTally[]> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        folderId: documents.folderId,
        total: sql<number>`count(*)`,
        readable: sql<number>`${familyCount('readable')} + count(*) FILTER (WHERE ${inFlight} AND ${modelRead()})`,
        failed: familyCount('failed'),
        held: familyCount('held'),
        unindexed: familyCount('unindexed'),
        latest: sql<string | null>`to_char(max(${documents.createdAt}) AT TIME ZONE 'UTC', ${ISO_MILLISECOND_FORMAT})`,
      })
      .from(documents)
      .where(and(listingWhere(shelf, organizationId, filters), leavingOut(leftOut)))
      .groupBy(documents.folderId)
      .limit(SHELF_SUMMARY_FOLDER_LIMIT),
  )
  return rows.map((row) => {
    const total = Number(row.total)
    const readable = Number(row.readable)
    const failed = Number(row.failed)
    const held = Number(row.held)
    const unindexed = Number(row.unindexed)
    return {
      folderId: row.folderId,
      total,
      readable,
      reading: Math.max(0, total - readable - failed - held - unindexed),
      failed,
      held,
      unindexed,
      latest: row.latest === null ? null : String(row.latest),
    }
  })
}

export async function listShelfFailedDocuments(
  shelf: DocumentShelf,
  organizationId: string,
  filters: ShelfReadFilters,
  leftOut: readonly string[] = [],
): Promise<Pick<ShelfSummary, 'failed' | 'failedTruncated'>> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({ id: documents.id, folderId: documents.folderId })
      .from(documents)
      .where(
        and(
          listingWhere(shelf, organizationId, filters),
          leavingOut(leftOut),
          inArray(sql`lower(${documents.status})`, declaredStatusesIn('failed')),
          retryAllowedSql(),
        ),
      )
      .orderBy(desc(documents.createdAt), asc(documents.id))
      .limit(SHELF_SUMMARY_FAILED_LIMIT + 1),
  )
  return {
    failed: rows.slice(0, SHELF_SUMMARY_FAILED_LIMIT).map((row) => ({ id: row.id, folderId: row.folderId })),
    failedTruncated: rows.length > SHELF_SUMMARY_FAILED_LIMIT,
  }
}

export function filenameLookupWhere(filenames: readonly string[]): SQL | undefined {
  const bounded = [...new Set(filenames.map(documentNameKey).filter((name) => name.length > 0))].slice(
    0,
    FILENAME_LOOKUP_MAX_NAMES,
  )
  if (bounded.length === 0) return undefined
  const exact = [...new Set(bounded.flatMap(documentNameVariants))]
  const folded = [...new Set(bounded.flatMap((name) => documentNameVariants(documentNameMatchKey(name))))]
  return or(inArray(documents.filename, exact), inArray(sql`lower(${documents.filename})`, folded))
}

export async function findDocumentsByFilenames(
  shelf: DocumentShelf,
  organizationId: string,
  filenames: readonly string[],
  {
    includeArchived = false,
    hiddenFolderIds,
    reader,
  }: Pick<ListProjectDocumentsOptions, 'includeArchived' | 'hiddenFolderIds' | 'reader'>,
): Promise<DocumentListRow[]> {
  const byName = filenameLookupWhere(filenames)
  if (!byName) return []
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db
      .select(documentListColumns)
      .from(documents)
      .where(and(listingWhere(shelf, organizationId, { includeArchived, hiddenFolderIds, reader }), byName))
      .orderBy(desc(documents.createdAt), asc(documents.id))
      .limit(DOCUMENT_LIST_LIMIT),
  )
}

export async function findDocumentsByIds(
  shelf: DocumentShelf,
  organizationId: string,
  ids: readonly string[],
  {
    includeArchived = false,
    hiddenFolderIds,
    reader,
  }: Pick<ListProjectDocumentsOptions, 'includeArchived' | 'hiddenFolderIds' | 'reader'>,
): Promise<DocumentListRow[]> {
  const bounded = [...new Set(ids)].filter(isUuid).slice(0, DOCUMENT_ID_LOOKUP_MAX_IDS)
  if (bounded.length === 0) return []
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db
      .select(documentListColumns)
      .from(documents)
      .where(and(listingWhere(shelf, organizationId, { includeArchived, hiddenFolderIds, reader }), inArray(documents.id, bounded)))
      .orderBy(desc(documents.createdAt), asc(documents.id))
      .limit(DOCUMENT_ID_LOOKUP_MAX_IDS),
  )
}

export function findProjectDocumentsByIds(
  projectId: string,
  organizationId: string,
  ids: readonly string[],
  options: Pick<ListProjectDocumentsOptions, 'includeArchived' | 'hiddenFolderIds' | 'reader'>,
): Promise<DocumentListRow[]> {
  return findDocumentsByIds(projectShelf(projectId), organizationId, ids, options)
}

export function findProjectDocumentsByFilenames(
  projectId: string,
  organizationId: string,
  filenames: readonly string[],
  options: Pick<ListProjectDocumentsOptions, 'includeArchived' | 'hiddenFolderIds' | 'reader'>,
): Promise<DocumentListRow[]> {
  return findDocumentsByFilenames(projectShelf(projectId), organizationId, filenames, options)
}

export async function findProjectDocumentsByContent(
  projectId: string,
  organizationId: string,
  contentHash: string,
  options: Pick<ListProjectDocumentsOptions, 'includeArchived' | 'hiddenFolderIds' | 'reader'>,
): Promise<DocumentListRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select(documentListColumns)
      .from(documents)
      .where(and(listingWhere(projectShelf(projectId), organizationId, options), eq(documents.contentHash, contentHash)))
      .orderBy(asc(documents.createdAt), asc(documents.id))
      .limit(DOCUMENT_LIST_LIMIT),
  )
}
