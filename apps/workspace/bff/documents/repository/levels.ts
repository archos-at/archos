import 'server-only'
import { and, asc, desc, eq, inArray, isNull, notInArray, or, sql, type AnyColumn, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import { fromDayOn } from '@/lib/db/predicates'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { pages } from '@/lib/db/schema/pages'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { isPageRow } from '@/lib/pages/page-rows'
import { projectShelf, shelfFolderWhere, type DocumentShelf } from '../shelf'
import { CURSOR_TIMESTAMP_FORMAT, type DocumentLevelCursor, type DocumentLevelSort, type DocumentListCursor } from '../list-cursor'
import type { DocumentLevelQuery } from '../list-query'
import { DOCUMENT_READ_FAMILIES, declaredStatusesIn, type DocumentReadFamily } from '../document-status'
import { documents } from '@/lib/db/schema/documents'
import { nameQueryOf, wordFit } from '@/lib/search/name-match'
import { boundListLimit, cursorCreatedAtColumn, DOCUMENT_LIST_LIMIT, documentListColumns, type DocumentListRow, listingWhere, type ListProjectDocumentsOptions } from './list'

export type ShelfReadFilters = Pick<ListProjectDocumentsOptions, 'authoredBy' | 'includeArchived' | 'hiddenFolderIds' | 'reader'>

export interface DocumentLevelPage {
  rows: DocumentListRow[]
  nextCursor: DocumentLevelCursor | null
  suggestion?: string
}

export type CompleteLevelPage = (
  page: DocumentLevelPage,
  shelf: DocumentShelf,
  organizationId: string,
  options: ShelfReadFilters & { level: DocumentLevelQuery },
) => Promise<DocumentLevelPage>

export const asRead: CompleteLevelPage = async (page) => page

function lastEditOfPageOrNewestVersion(): SQL {
  const page = sql`(SELECT ${pages.editedAt} FROM ${pages} WHERE ${pages.documentId} = ${documents.id} AND ${pages.organizationId} = ${documents.organizationId})`
  const version = sql`(SELECT ${documentVersions.createdAt} FROM ${documentVersions} WHERE ${documentVersions.documentId} = ${documents.id} AND ${documentVersions.organizationId} = ${documents.organizationId} ORDER BY ${documentVersions.versionNumber} DESC LIMIT 1)`
  return sql`coalesce(CASE WHEN ${isPageRow()} THEN ${page} END, ${version}, ${documents.createdAt})`
}

function levelSortKey(sort: DocumentLevelSort): SQL {
  switch (sort) {
    case 'added':
      return sql`${documents.createdAt}`
    case 'edited':
      return lastEditOfPageOrNewestVersion()
    case 'name':
      return sql`coalesce(${documents.displayName}, ${documents.filename}) COLLATE "natural_name"`
    case 'size':
      return sql`coalesce(${documents.fileSize}, -1)`
  }
}

function levelCursorValueColumn(sort: DocumentLevelSort): SQL<string> {
  switch (sort) {
    case 'added':
      return cursorCreatedAtColumn
    case 'edited':
      return sql<string>`to_char(${lastEditOfPageOrNewestVersion()} AT TIME ZONE 'UTC', ${CURSOR_TIMESTAMP_FORMAT})`
    case 'name':
      return sql<string>`coalesce(${documents.displayName}, ${documents.filename})`
    case 'size':
      return sql<string>`coalesce(${documents.fileSize}, -1)::text`
  }
}

function levelCursorBound(cursor: DocumentLevelCursor): SQL {
  switch (cursor.sort) {
    case 'added':
    case 'edited':
      return sql`(${cursor.value}::timestamp AT TIME ZONE 'UTC')`
    case 'name':
      return sql`${cursor.value}::text`
    case 'size':
      return sql`${cursor.value}::integer`
  }
}

export function afterDocumentLevelCursor(cursor: DocumentLevelCursor): SQL {
  const key = levelSortKey(cursor.sort)
  const bound = levelCursorBound(cursor)
  const past = cursor.dir === 'asc' ? sql`${key} > ${bound}` : sql`${key} < ${bound}`
  return sql`(${past} OR (${key} = ${bound} AND ${documents.id} > ${cursor.id}::uuid))`
}

export const nameWordsOf = (name: SQL | AnyColumn): SQL =>
  sql`regexp_replace(fold_german(${name}), '[[:space:]_.-]+', ' ', 'g')`

export function nameContains(q: string | undefined): SQL | undefined {
  if ((q?.trim() ?? '') === '') return undefined
  const { phrase, words } = nameQueryOf(q ?? '')
  if (phrase === '') return sql`false`
  const names = [nameWordsOf(documents.filename), nameWordsOf(sql`coalesce(${documents.displayName}, '')`)]
  const inAName = (word: string): SQL | undefined => or(...names.map((name) => holdsWord(name, word)))
  const asTyped = or(...names.map((name) => sql`strpos(${name}, ${phrase}) > 0`))
  return words.length > 1 ? or(asTyped, and(...words.map(inAName))) : asTyped
}

function holdsWord(name: SQL, word: string): SQL {
  const fit = wordFit(word)
  if (fit === 'anywhere') return sql`strpos(${name}, ${word}) > 0`
  const escaped = word.replace(/[^\p{L}\p{N}]/gu, '\\$&')
  return sql`${name} ~ ${`(^|[^[:alnum:]])${escaped}${fit === 'whole' ? '($|[^[:alnum:]])' : ''}`}`
}

export function readFamilyWhere(states: readonly DocumentReadFamily[] | undefined): SQL | undefined {
  const wanted = [...new Set(states ?? [])]
  if (wanted.length === 0 || wanted.length === DOCUMENT_READ_FAMILIES.length) return undefined
  const lowered = sql`lower(${documents.status})`
  const declaredElsewhere = DOCUMENT_READ_FAMILIES.filter((family) => family !== 'reading').flatMap(declaredStatusesIn)
  return or(
    ...wanted.map((family) =>
      family === 'reading' ? notInArray(lowered, declaredElsewhere) : inArray(lowered, declaredStatusesIn(family)),
    ),
  )
}

export function folderSubtreeWhere(shelf: DocumentShelf, organizationId: string, folderId: string): SQL {
  const root = alias(projectFolders, 'subtree_root')
  const subtree = getDb()
    .select({ id: projectFolders.id })
    .from(projectFolders)
    .innerJoin(
      root,
      and(
        eq(root.id, folderId),
        eq(root.organizationId, projectFolders.organizationId),
        eq(root.scope, projectFolders.scope),
        sql`${root.projectId} IS NOT DISTINCT FROM ${projectFolders.projectId}`,
        sql`${root.ownerUserId} IS NOT DISTINCT FROM ${projectFolders.ownerUserId}`,
        isNull(root.deletedAt),
      ),
    )
    .where(
      and(
        shelfFolderWhere(shelf, organizationId),
        or(eq(projectFolders.id, root.id), sql`left(${projectFolders.path}, length(${root.path}) + 1) = ${root.path} || '/'`),
      ),
    )
  return inArray(documents.folderId, subtree)
}

function folderPlaceWhere(shelf: DocumentShelf, organizationId: string, folderId: string | null, subtree: boolean): SQL {
  if (folderId === null) return isNull(documents.folderId)
  return subtree ? folderSubtreeWhere(shelf, organizationId, folderId) : eq(documents.folderId, folderId)
}

function levelWhere(shelf: DocumentShelf, organizationId: string, { folderId, subtree, q, states, since, cursor }: DocumentLevelQuery): SQL[] {
  const where: SQL[] = []
  if (folderId !== undefined) where.push(folderPlaceWhere(shelf, organizationId, folderId, subtree === true))
  const named = nameContains(q)
  if (named) where.push(named)
  const family = readFamilyWhere(states)
  if (family) where.push(family)
  if (since) where.push(fromDayOn(documents.createdAt, since))
  if (cursor) where.push(afterDocumentLevelCursor(cursor))
  return where
}

export function readDocumentLevelPage(
  fetched: Array<DocumentListRow & { cursorValue: string }>,
  level: Pick<DocumentLevelQuery, 'sort' | 'dir'>,
  limit: number,
): DocumentLevelPage {
  const bounded = boundListLimit(limit)
  const hasMore = fetched.length > bounded
  const page = hasMore ? fetched.slice(0, bounded) : fetched
  const rows = page.map(({ cursorValue: _cursor, ...row }) => ({
    ...row,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  }))
  const last = page.at(-1)
  return {
    rows,
    nextCursor:
      hasMore && last ? { sort: level.sort, dir: level.dir, value: String(last.cursorValue), id: last.id } : null,
  }
}

const NAME_WORDS_MAX = 5_000

export async function listLevelNameWords(
  shelf: DocumentShelf,
  organizationId: string,
  { level, ...filters }: ShelfReadFilters & { level: DocumentLevelQuery },
  initials: readonly string[],
): Promise<string[]> {
  const rows = await withTenant({ organizationId }, () => {
    const names = getDb()
      .select({
        word: sql<string>`regexp_split_to_table(concat_ws(' ', ${documents.filename}, ${documents.displayName}), '[[:space:]_.,;:()/-]+')`.as('word'),
      })
      .from(documents)
      .where(and(listingWhere(shelf, organizationId, filters), ...levelWhere(shelf, organizationId, { ...level, q: undefined })))
      .as('names')
    return getDb()
      .selectDistinct({ word: names.word })
      .from(names)
      .where(inArray(sql`lower(left(${names.word}, 1))`, [...initials]))
      .limit(NAME_WORDS_MAX)
  })
  return rows.map((row) => String(row.word))
}

export async function listDocumentLevelPage(
  shelf: DocumentShelf,
  organizationId: string,
  { level, ...filters }: ShelfReadFilters & { level: DocumentLevelQuery },
): Promise<DocumentLevelPage> {
  const db = getDb()
  const bounded = boundListLimit(level.limit)
  const key = levelSortKey(level.sort)
  const fetched = await withTenant({ organizationId }, () =>
    db
      .select({ ...documentListColumns, cursorValue: levelCursorValueColumn(level.sort) })
      .from(documents)
      .where(and(listingWhere(shelf, organizationId, filters), ...levelWhere(shelf, organizationId, level)))
      .orderBy(level.dir === 'asc' ? asc(key) : desc(key), asc(documents.id))
      .limit(bounded + 1),
  )
  return readDocumentLevelPage(fetched, level, bounded)
}

export interface DocumentListPage {
  rows: DocumentListRow[]
  nextCursor: DocumentListCursor | null
}

export async function listProjectDocumentPage(
  projectId: string,
  organizationId: string,
  { limit = DOCUMENT_LIST_LIMIT, cursor, ...filters }: ShelfReadFilters & { limit?: number; cursor?: DocumentListCursor },
): Promise<DocumentListPage> {
  const newestFirst = { sort: 'added', dir: 'desc' } as const
  const { rows, nextCursor } = await listDocumentLevelPage(projectShelf(projectId), organizationId, {
    ...filters,
    level: { ...newestFirst, limit, cursor: cursor && { ...newestFirst, value: cursor.createdAt, id: cursor.id } },
  })
  return { rows, nextCursor: nextCursor && { createdAt: nextCursor.value, id: nextCursor.id } }
}
