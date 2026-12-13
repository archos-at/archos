import 'server-only'
import { and, asc, desc, eq, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withOptionalTenant } from '@/lib/db/tenant-context'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import { NAMESPACED_AGENT_PRODUCERS } from '../agent-namespace'
import { outsideTheBin } from '../shelf'
import { documentVisibleTo, internalRead, SCREENED_ONLY } from '../visibility'

export interface StoredDocumentFile {
  id: string
  fileId: string | null
  contentType: string | null
  versionId: string | null
}

const storedFileColumns = {
  id: documents.id,
  fileId: documents.fileId,
  contentType: documents.contentType,
  versionId: documents.publishedVersionId,
}

function readableUserFileIn(collectionName: string, organizationId: string | undefined): SQL[] {
  return [
    eq(documents.collectionName, collectionName),
    eq(documents.authoredBy, 'user'),
    ...(organizationId ? [eq(documents.organizationId, organizationId)] : []),
  ]
}

const NAME_AMBIGUITY_PROBE = 2

export async function findStoredFilesByCollectionAndFilename(
  collectionName: string,
  filename: string,
  organizationId?: string,
): Promise<StoredDocumentFile[]> {
  const db = getDb()
  return withOptionalTenant(
    organizationId,
    'internal document-file lookup: the service-token caller identifies the row by its ' +
      'unguessable collection name and carries no organization',
    () =>
      db
        .select(storedFileColumns)
        .from(documents)
        .where(
          and(
            eq(documents.filename, filename),
            ...readableUserFileIn(collectionName, organizationId),
            eq(documents.lifecycle, 'active'),
            outsideTheBin(),
            documentVisibleTo(SCREENED_ONLY),
          ),
        )
        .orderBy(desc(documents.createdAt))
        .limit(NAME_AMBIGUITY_PROBE),
  )
}

export async function findReadableStoredFileById(
  documentId: string,
  collectionName: string,
  organizationId?: string,
): Promise<StoredDocumentFile | null> {
  const db = getDb()
  const [row] = await withOptionalTenant(
    organizationId,
    'internal document-file lookup: the service-token caller identifies the row by its ' +
      'unguessable document id and collection name and carries no organization',
    () =>
      db
        .select(storedFileColumns)
        .from(documents)
        .where(
          and(eq(documents.id, documentId), ...readableUserFileIn(collectionName, organizationId), documentVisibleTo(SCREENED_ONLY)),
        )
        .limit(1),
  )
  return row ?? null
}

export async function findPublishedVersionFile(
  documentId: string,
  versionId: string,
  organizationId?: string,
): Promise<StoredDocumentFile | null> {
  const db = getDb()
  const [row] = await withOptionalTenant(
    organizationId,
    'internal document-file lookup of an earlier version: the document was already found readable ' +
      'by id and collection, the version must belong to it',
    () =>
      db
        .select({
          id: documentVersions.documentId,
          fileId: documentVersions.fileId,
          contentType: documentVersions.contentType,
          versionId: documentVersions.id,
        })
        .from(documentVersions)
        .where(
          and(
            eq(documentVersions.id, versionId),
            eq(documentVersions.documentId, documentId),
            isNotNull(documentVersions.publishedAt),
          ),
        )
        .limit(1),
  )
  return row ?? null
}

export async function documentExistsInCollection(
  documentId: string,
  collectionName: string,
  organizationId?: string,
): Promise<boolean> {
  const db = getDb()
  const [row] = await withOptionalTenant(
    organizationId,
    'internal document-exists: the ingest pipeline identifies the row by its unguessable ' +
      'document id and collection name, and carries no organization for a project collection',
    () =>
      db
        .select({ id: documents.id })
        .from(documents)
        .where(
          and(
            eq(documents.id, documentId),
            eq(documents.collectionName, collectionName),
            ...(organizationId ? [eq(documents.organizationId, organizationId)] : []),
            eq(documents.lifecycle, 'active'),
            sql`NOT EXISTS (SELECT 1 FROM project_folders f WHERE f.id = ${documents.folderId} AND f.deleted_at IS NOT NULL)`,
            documentVisibleTo(internalRead('ingest')),
          ),
        )
        .limit(1),
  )
  return row !== undefined
}

export interface CollectionDocumentId {
  id: string
  filename: string
  folderId: string | null
}

export async function listDocumentIdsInCollection(
  collectionName: string,
  organizationId?: string,
): Promise<CollectionDocumentId[]> {
  const db = getDb()
  return withOptionalTenant(
    organizationId,
    'internal document-ids: the backend maps the names its index stored to document ids, per ' +
      'unguessable collection name, and carries no organization for a project collection',
    () =>
      db
        .select({ id: documents.id, filename: documents.filename, folderId: documents.folderId })
        .from(documents)
        .where(
          and(
            eq(documents.collectionName, collectionName),
            ...(organizationId ? [eq(documents.organizationId, organizationId)] : []),
            or(eq(documents.authoredBy, 'user'), inArray(documents.authoredByProducer, [...NAMESPACED_AGENT_PRODUCERS])),
            documentVisibleTo(internalRead('identity')),
          ),
        )
        .orderBy(asc(documents.id)),
  )
}
