import 'server-only'
import { and, asc, desc, eq, inArray, isNull, lt, lte, ne, notInArray, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import { documentVersions, type DocumentVersion } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import { pageLinks, pages, type PageRow } from '@/lib/db/schema/pages'
import { withTenant } from '@/lib/db/tenant-context'
import { outsideTheBin } from '@/lib/documents/shelf'
import { roundCondition } from '@/lib/documents/version-repository/rounds'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import type { PageHold } from './page-wire'

export interface PageEdit {
  documentId: string
  organizationId: string
  editedBy: string
  settlesAt: Date | null
  held: PageHold[] | null
}

export type LastEdit = Pick<PageRow, 'editedBy' | 'editedAt'>

export async function recordPageEdit({ documentId, organizationId, editedBy, settlesAt, held }: PageEdit): Promise<LastEdit> {
  const edit = { editedBy, editedAt: new Date(), settlesAt, held }
  await withTenant({ organizationId }, () =>
    getDb()
      .insert(pages)
      .values({ documentId, organizationId, ...edit })
      .onConflictDoUpdate({ target: pages.documentId, set: edit, setWhere: eq(pages.organizationId, organizationId) }),
  )
  return edit
}

export async function insertPage(row: Pick<PageRow, 'documentId' | 'organizationId' | 'parentDocumentId' | 'editedBy' | 'icon'>): Promise<void> {
  await withTenant({ organizationId: row.organizationId }, () => getDb().insert(pages).values(row).onConflictDoNothing())
}

/** Answers false when the page would come to lie in itself. */
export function arrangePageIn(
  page: Pick<PageRow, 'documentId' | 'organizationId' | 'editedBy'>,
  asked: Partial<Pick<PageRow, 'parentDocumentId' | 'icon'>>,
): Promise<boolean> {
  const { documentId, organizationId } = page
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`page_places:${organizationId}`}, 0))`)
      if (asked.parentDocumentId) {
        const [inItself] = await tx.execute(sql`
          WITH RECURSIVE above AS (
            SELECT ${asked.parentDocumentId}::uuid AS id
            UNION
            SELECT p.parent_document_id FROM ${pages} p JOIN above ON p.document_id = above.id
            WHERE p.organization_id = ${organizationId} AND p.parent_document_id IS NOT NULL
          )
          SELECT id FROM above WHERE id = ${documentId}::uuid
        `)
        if (inItself) return false
      }
      await tx
        .insert(pages)
        .values({ ...page, ...asked })
        .onConflictDoUpdate({ target: pages.documentId, set: asked, setWhere: eq(pages.organizationId, organizationId) })
      return true
    }),
  )
}

export async function findPage(documentId: string, organizationId: string): Promise<PageRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(pages)
      .where(and(eq(pages.documentId, documentId), eq(pages.organizationId, organizationId)))
      .limit(1),
  )
  return row ?? null
}

export type PageOnShelf = Pick<PageRow, 'documentId' | 'parentDocumentId' | 'editedAt' | 'editedBy' | 'icon'>

export function listPagesAmong(documentIds: readonly string[], organizationId: string): Promise<PageOnShelf[]> {
  if (documentIds.length === 0) return Promise.resolve([])
  return withTenant({ organizationId }, () =>
    getDb()
      .select({ documentId: pages.documentId, parentDocumentId: pages.parentDocumentId, editedAt: pages.editedAt, editedBy: pages.editedBy, icon: pages.icon })
      .from(pages)
      .where(and(eq(pages.organizationId, organizationId), inArray(pages.documentId, [...documentIds]))),
  )
}

export type ParentOnShelf = Pick<typeof documents.$inferSelect, 'id' | 'filename' | 'displayName' | 'projectId' | 'folderId'>

export function listParentsOnShelf(documentIds: readonly string[], organizationId: string, reader: DocumentReader): Promise<ParentOnShelf[]> {
  if (documentIds.length === 0) return Promise.resolve([])
  const child = alias(documents, 'child')
  return withTenant({ organizationId }, () =>
    getDb()
      .selectDistinct({ id: documents.id, filename: documents.filename, displayName: documents.displayName, projectId: documents.projectId, folderId: documents.folderId })
      .from(pages)
      .innerJoin(child, and(eq(child.id, pages.documentId), eq(child.organizationId, organizationId)))
      .innerJoin(
        documents,
        and(
          eq(documents.id, pages.parentDocumentId),
          eq(documents.organizationId, organizationId),
          eq(documents.scope, child.scope),
          sql`${documents.projectId} IS NOT DISTINCT FROM ${child.projectId}`,
          sql`${documents.ownerUserId} IS NOT DISTINCT FROM ${child.ownerUserId}`,
        ),
      )
      .where(and(eq(pages.organizationId, organizationId), inArray(pages.documentId, [...documentIds]), outsideTheBin(), documentVisibleTo(reader))),
  )
}

const neverTimed = () => and(isNull(pages.settlesAt), isNull(pages.held))

export async function stopSettling(documentId: string, organizationId: string, dueBy: Date, held: PageHold[] | null = null): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb()
      .update(pages)
      .set({ settlesAt: null, held })
      .where(and(eq(pages.documentId, documentId), eq(pages.organizationId, organizationId), or(lte(pages.settlesAt, dueBy), neverTimed()))),
  )
}

export type PageToSettle = Pick<PageRow, 'documentId' | 'organizationId' | 'editedBy'>

const TO_SETTLE = { documentId: pages.documentId, organizationId: pages.organizationId, editedBy: pages.editedBy }

export function listPagesToSettle(now: Date, limit: number): Promise<PageToSettle[]> {
  return getDb().select(TO_SETTLE).from(pages).where(lte(pages.settlesAt, now)).orderBy(asc(pages.settlesAt)).limit(limit)
}

/** Edits of the agent that no clock was started for, quiet since `quietSince` and still written on the current version. */
export function listUntimedAgentEdits(quietSince: Date, limit: number): Promise<PageToSettle[]> {
  return getDb()
    .select(TO_SETTLE)
    .from(documentVersions)
    .innerJoin(pages, and(eq(pages.documentId, documentVersions.documentId), eq(pages.organizationId, documentVersions.organizationId)))
    .innerJoin(documents, and(eq(documents.id, documentVersions.documentId), eq(documents.organizationId, documentVersions.organizationId)))
    .where(
      and(
        eq(documentVersions.state, 'draft'),
        eq(documentVersions.createdByActor, 'agent'),
        roundCondition('none'),
        sql`${documentVersions.baseVersionId} IS NOT DISTINCT FROM ${documents.publishedVersionId}`,
        neverTimed(),
        lte(pages.editedAt, quietSince),
        lte(documentVersions.updatedAt, quietSince),
      ),
    )
    .orderBy(asc(documentVersions.updatedAt))
    .limit(limit)
}

/** The newest version a person wrote below `versionNumber`, of those that were ever current. */
export async function findVersionByPersonBefore(documentId: string, organizationId: string, versionNumber: number): Promise<DocumentVersion | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.documentId, documentId),
          eq(documentVersions.organizationId, organizationId),
          eq(documentVersions.createdByActor, 'human'),
          inArray(documentVersions.state, ['published', 'superseded']),
          lt(documentVersions.versionNumber, versionNumber),
        ),
      )
      .orderBy(desc(documentVersions.versionNumber))
      .limit(1),
  )
  return row ?? null
}

export async function passScreening(documentId: string, organizationId: string, contentHash: string): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb()
      .update(documents)
      .set({ screenedHash: contentHash, screeningOutcome: 'clean' })
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, organizationId),
          eq(documents.contentHash, contentHash),
          ne(documents.status, 'quarantined'),
        ),
      ),
  )
}

export async function replacePageLinks(sourceDocumentId: string, organizationId: string, targetIds: readonly string[]): Promise<void> {
  const targets = targetIds.filter((id) => id !== sourceDocumentId)
  await withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx
        .delete(pageLinks)
        .where(
          and(
            eq(pageLinks.sourceDocumentId, sourceDocumentId),
            eq(pageLinks.organizationId, organizationId),
            targets.length > 0 ? notInArray(pageLinks.targetDocumentId, targets) : undefined,
          ),
        )
      if (targets.length === 0) return
      await tx
        .insert(pageLinks)
        .select(
          tx
            .select({
              sourceDocumentId: sql<string>`${sourceDocumentId}::uuid`.as('source_document_id'),
              targetDocumentId: documents.id,
              organizationId: documents.organizationId,
            })
            .from(documents)
            .where(and(eq(documents.organizationId, organizationId), inArray(documents.id, targets))),
        )
        .onConflictDoNothing()
    }),
  )
}

export async function listChildPageIds(documentId: string, organizationId: string, limit: number): Promise<string[]> {
  const children = await withTenant({ organizationId }, () =>
    getDb()
      .select({ id: pages.documentId })
      .from(pages)
      .innerJoin(documents, and(eq(documents.id, pages.documentId), eq(documents.organizationId, organizationId)))
      .where(and(eq(pages.parentDocumentId, documentId), eq(pages.organizationId, organizationId)))
      .orderBy(asc(documents.createdAt), asc(documents.id))
      .limit(limit),
  )
  return children.map(({ id }) => id)
}

export async function listLinkedDocumentIds(documentId: string, organizationId: string, limit: number): Promise<{ links: string[]; linksCut: boolean; linkedFrom: string[] }> {
  const [links, linkedFrom] = await withTenant({ organizationId }, () =>
    Promise.all([
      getDb()
        .select({ id: pageLinks.targetDocumentId })
        .from(pageLinks)
        .where(and(eq(pageLinks.sourceDocumentId, documentId), eq(pageLinks.organizationId, organizationId)))
        .limit(limit + 1),
      getDb()
        .select({ id: pageLinks.sourceDocumentId })
        .from(pageLinks)
        .where(and(eq(pageLinks.targetDocumentId, documentId), eq(pageLinks.organizationId, organizationId)))
        .limit(limit),
    ]),
  )
  return { links: links.slice(0, limit).map(({ id }) => id), linksCut: links.length > limit, linkedFrom: linkedFrom.map(({ id }) => id) }
}
