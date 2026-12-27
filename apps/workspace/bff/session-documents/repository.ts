import 'server-only'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { withTenant } from '@/lib/db/tenant-context'
import { documents, type Document } from '@/lib/db/schema/documents'
import { DOCUMENT_LIST_LIMIT, documentListColumns, type DocumentListRow } from '@/lib/documents/repository'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'

export const SESSION_DOCUMENT_LIST_LIMIT = 100

export async function listSessionDocuments(
  conversationId: string,
  organizationId: string,
  reader: DocumentReader,
  limit = SESSION_DOCUMENT_LIST_LIMIT,
): Promise<DocumentListRow[]> {
  const boundedLimit = Math.min(Math.max(1, Math.trunc(limit)), DOCUMENT_LIST_LIMIT)
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db
      .select(documentListColumns)
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, organizationId),
          eq(documents.scope, 'session'),
          eq(documents.conversationId, conversationId),
          documentVisibleTo(reader),
        ),
      )
      .orderBy(desc(documents.createdAt))
      .limit(boundedLimit),
  )
}

export async function listSessionDocumentsForCleanup(
  conversationId: string,
  organizationId: string,
  limit = SESSION_DOCUMENT_LIST_LIMIT,
): Promise<Document[]> {
  const boundedLimit = Math.min(Math.max(1, Math.trunc(limit)), DOCUMENT_LIST_LIMIT)
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, organizationId),
          eq(documents.scope, 'session'),
          eq(documents.conversationId, conversationId),
        ),
      )
      .orderBy(desc(documents.createdAt))
      .limit(boundedLimit),
  )
}

export async function findSessionDocument(
  documentId: string,
  organizationId: string,
  reader: DocumentReader,
): Promise<Document | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, organizationId),
          eq(documents.scope, 'session'),
          documentVisibleTo(reader),
        ),
      )
      .limit(1),
  )
  return row ?? null
}

export async function deleteSessionDocument(
  documentId: string,
  organizationId: string,
  conversationId: string,
  db: DbExecutor = getDb(),
): Promise<number> {
  const deleted = await withTenant({ organizationId }, () =>
    db
      .delete(documents)
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, organizationId),
          eq(documents.scope, 'session'),
          eq(documents.conversationId, conversationId),
        ),
      )
      .returning({ id: documents.id }),
  )
  return deleted.length
}

export async function deleteSessionDocumentsByIds(
  documentIds: string[],
  organizationId: string,
  conversationId: string,
): Promise<void> {
  if (documentIds.length === 0) return
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db
      .delete(documents)
      .where(
        and(
          inArray(documents.id, documentIds),
          eq(documents.organizationId, organizationId),
          eq(documents.scope, 'session'),
          eq(documents.conversationId, conversationId),
        ),
      ),
  )
}
