import 'server-only'
import { and, asc, desc, eq, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withOptionalTenant } from '@/lib/db/tenant-context'
import { documents } from '@/lib/db/schema/documents'
import { outsideTheBin } from '../shelf'
import type { DocumentScreeningOutcome } from '@/lib/db/schema/documents'
import { documentVisibleTo, internalRead, memberReader, screenedFor, underLiveNameIndex, type DocumentReader } from '../visibility'

export interface StoredDocumentFile {
  id: string
  organizationId: string
  fileId: string | null
  contentType: string | null
  versionId: string | null
  status: string
  authoredBy: string
  screeningOutcome: DocumentScreeningOutcome | null
  contentHash: string | null
  screenedHash: string | null
}

const storedFileColumns = {
  id: documents.id,
  organizationId: documents.organizationId,
  fileId: documents.fileId,
  contentType: documents.contentType,
  versionId: documents.publishedVersionId,
  status: documents.status,
  authoredBy: documents.authoredBy,
  screeningOutcome: documents.screeningOutcome,
  contentHash: documents.contentHash,
  screenedHash: documents.screenedHash,
}

export interface StoredFileReader {
  readonly userId?: string
}

export type StoredFileName = { readonly documentId: string } | { readonly filename: string }

function storedFileIn(collectionName: string, organizationId: string | undefined, reader: DocumentReader): SQL[] {
  return [
    eq(documents.collectionName, collectionName),
    ...(organizationId ? [eq(documents.organizationId, organizationId)] : []),
    eq(documents.lifecycle, 'active'),
    outsideTheBin(),
    documentVisibleTo(reader),
  ].filter((condition): condition is SQL => condition !== undefined)
}

function readableFileIn(collectionName: string, organizationId: string | undefined, reader: StoredFileReader): SQL[] {
  return storedFileIn(collectionName, organizationId, screenedFor(reader.userId))
}

const NAME_AMBIGUITY_PROBE = 2

export async function findStoredFilesByCollectionAndFilename(
  collectionName: string,
  filename: string,
  organizationId?: string,
  reader: StoredFileReader = {},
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
            ...readableFileIn(collectionName, organizationId, reader),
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
  reader: StoredFileReader = {},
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
        .where(and(eq(documents.id, documentId), ...readableFileIn(collectionName, organizationId, reader)))
        .limit(1),
  )
  return row ?? null
}

/** What a person's own upload waits for, once no screened document answers to the name. Its state only, never its file. */
export async function findUncheckedDocumentOf(
  userId: string,
  name: StoredFileName,
  collectionName: string,
  organizationId: string,
): Promise<{ status: string } | null> {
  const named = 'documentId' in name ? eq(documents.id, name.documentId) : eq(documents.filename, name.filename)
  const [row] = await withOptionalTenant(
    organizationId,
    'internal document-file lookup: why the document it names is not served yet',
    () =>
      getDb()
        .select({ status: documents.status })
        .from(documents)
        .where(and(named, eq(documents.createdBy, userId), ...storedFileIn(collectionName, organizationId, memberReader(userId))))
        .orderBy(desc(documents.createdAt))
        .limit(1),
  )
  return row ?? null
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
            underLiveNameIndex(),
            documentVisibleTo(internalRead('identity')),
          ),
        )
        .orderBy(asc(documents.id)),
  )
}
