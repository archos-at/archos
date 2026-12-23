import 'server-only'
import { and, asc, eq, inArray, isNotNull, lte, ne, notInArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { pageLinks, pages, type PageRow } from '@/lib/db/schema/pages'
import { withTenant } from '@/lib/db/tenant-context'
import type { PageHold } from './page-wire'

export interface PageEdit {
  documentId: string
  organizationId: string
  editedBy: string
  settlesAt: Date | null
  held: PageHold[] | null
}

export async function recordPageEdit({ documentId, organizationId, editedBy, settlesAt, held }: PageEdit): Promise<void> {
  const edit = { editedBy, editedAt: new Date(), settlesAt, held }
  await withTenant({ organizationId }, () =>
    getDb()
      .insert(pages)
      .values({ documentId, organizationId, ...edit })
      .onConflictDoUpdate({ target: pages.documentId, set: edit, setWhere: eq(pages.organizationId, organizationId) }),
  )
}

export async function insertPage(row: Pick<PageRow, 'documentId' | 'organizationId' | 'parentDocumentId' | 'editedBy'>): Promise<void> {
  await withTenant({ organizationId: row.organizationId }, () => getDb().insert(pages).values(row).onConflictDoNothing())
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

export async function stopSettling(documentId: string, organizationId: string, dueBy: Date, held: PageHold[] | null = null): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb()
      .update(pages)
      .set({ settlesAt: null, held })
      .where(and(eq(pages.documentId, documentId), eq(pages.organizationId, organizationId), lte(pages.settlesAt, dueBy))),
  )
}

export function listPagesToSettle(now: Date, limit: number): Promise<Pick<PageRow, 'documentId' | 'organizationId' | 'editedBy'>[]> {
  return getDb()
    .select({ documentId: pages.documentId, organizationId: pages.organizationId, editedBy: pages.editedBy })
    .from(pages)
    .where(and(isNotNull(pages.settlesAt), lte(pages.settlesAt, now)))
    .orderBy(asc(pages.settlesAt))
    .limit(limit)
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

export async function listLinkedDocumentIds(documentId: string, organizationId: string, limit: number): Promise<{ links: string[]; linkedFrom: string[] }> {
  const [links, linkedFrom] = await withTenant({ organizationId }, () =>
    Promise.all([
      getDb()
        .select({ id: pageLinks.targetDocumentId })
        .from(pageLinks)
        .where(and(eq(pageLinks.sourceDocumentId, documentId), eq(pageLinks.organizationId, organizationId)))
        .limit(limit),
      getDb()
        .select({ id: pageLinks.sourceDocumentId })
        .from(pageLinks)
        .where(and(eq(pageLinks.targetDocumentId, documentId), eq(pageLinks.organizationId, organizationId)))
        .limit(limit),
    ]),
  )
  return { links: links.map(({ id }) => id), linkedFrom: linkedFrom.map(({ id }) => id) }
}
