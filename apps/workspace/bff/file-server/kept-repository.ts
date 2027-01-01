import 'server-only'
import { createHash } from 'node:crypto'
import { and, asc, desc, eq, gt, inArray, isNotNull, lt, ne, notExists } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documents, type Document } from '@/lib/db/schema/documents'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { fileServerKeeps, fileServerKeptFiles, type FileServer, type FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { withTenant } from '@/lib/db/tenant-context'
import { internalRead } from '@/lib/documents/document-reader'
import { documentVisibleTo } from '@/lib/documents/visibility'
import { folded, spelled } from './mount'
import type { Held } from './standing'

export const RECOGNISED = 'recognised'

/** Which file of which machine this is. Only Linux tells names apart by their case. */
export function pathKeyOf(server: Pick<FileServer, 'machineId' | 'platform'>, path: string): string {
  const place = server.platform === 'linux' ? spelled(path) : folded(path)
  return createHash('sha256').update(JSON.stringify([server.machineId, place])).digest('hex')
}

interface KeptPlace {
  organizationId: string
  projectId: string
  pathKey: string
}

const EARLIER_AT_MOST = 20

export const keptBefore = ({ organizationId, projectId, pathKey }: KeptPlace): Promise<FileServerKeptFile[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.projectId, projectId), eq(fileServerKeptFiles.pathKey, pathKey)))
      .orderBy(desc(fileServerKeptFiles.keptAt), desc(fileServerKeptFiles.id))
      .limit(EARLIER_AT_MOST)
  )

export type KeptNow = Pick<FileServerKeptFile, 'documentId' | 'pathKey' | 'size' | 'modifiedAt' | 'sha256'>

export const keptAmong = (organizationId: string, projectId: string, pathKeys: readonly string[]): Promise<KeptNow[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ documentId: fileServerKeptFiles.documentId, pathKey: fileServerKeptFiles.pathKey, size: fileServerKeptFiles.size, modifiedAt: fileServerKeptFiles.modifiedAt, sha256: fileServerKeptFiles.sha256 })
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.projectId, projectId), inArray(fileServerKeptFiles.pathKey, [...pathKeys])))
      .orderBy(desc(fileServerKeptFiles.keptAt), desc(fileServerKeptFiles.id))
  )

export const heldContents = (organizationId: string, documentIds: readonly string[]): Promise<Held[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ documentId: documentVersions.documentId, contentHash: documentVersions.contentHash, fileSize: documentVersions.fileSize, createdAt: documentVersions.createdAt, publishedAt: documentVersions.publishedAt })
      .from(documentVersions)
      .where(and(eq(documentVersions.organizationId, organizationId), inArray(documentVersions.documentId, [...documentIds])))
      .orderBy(asc(documentVersions.versionNumber))
  )

export async function recordKept(values: typeof fileServerKeptFiles.$inferInsert): Promise<void> {
  await withTenant({ organizationId: values.organizationId }, () => getDb().insert(fileServerKeptFiles).values(values))
}

/** The bytes are the same, only their date moved: next time the listing alone tells. */
export async function noteSeen({ organizationId, id }: FileServerKeptFile, modifiedAt: Date): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb().update(fileServerKeptFiles).set({ modifiedAt }).where(and(eq(fileServerKeptFiles.id, id), eq(fileServerKeptFiles.organizationId, organizationId)))
  )
}

export async function originOf(organizationId: string, documentId: string): Promise<FileServerKeptFile | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.documentId, documentId)))
      .orderBy(desc(fileServerKeptFiles.keptAt), desc(fileServerKeptFiles.id))
      .limit(1)
  )
  return row ?? null
}

export async function documentsKept(organizationId: string, projectId: string, documentIds: readonly string[]): Promise<ReadonlySet<string>> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .selectDistinct({ documentId: fileServerKeptFiles.documentId })
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.projectId, projectId), inArray(fileServerKeptFiles.documentId, [...documentIds])))
  )
  return new Set(rows.map(({ documentId }) => documentId))
}

export async function lastKeptIn(organizationId: string, projectId: string, limit: number): Promise<FileServerKeptFile[]> {
  const latest = await withTenant({ organizationId }, () =>
    getDb()
      .selectDistinctOn([fileServerKeptFiles.documentId])
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.projectId, projectId)))
      .orderBy(fileServerKeptFiles.documentId, desc(fileServerKeptFiles.keptAt), desc(fileServerKeptFiles.id))
  )
  return latest.toSorted((one, other) => other.keptAt.getTime() - one.keptAt.getTime()).slice(0, limit)
}

export async function latestCopiesFrom(organizationId: string, serverId: string): Promise<FileServerKeptFile[]> {
  const latest = await withTenant({ organizationId }, () =>
    getDb()
      .selectDistinctOn([fileServerKeptFiles.documentId])
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.serverId, serverId), ne(fileServerKeptFiles.keptBy, RECOGNISED)))
      .orderBy(fileServerKeptFiles.documentId, desc(fileServerKeptFiles.keptAt), desc(fileServerKeptFiles.id))
  )
  return latest.toSorted((one, other) => other.keptAt.getTime() - one.keptAt.getTime())
}

export type FiledDocument = Pick<Document, 'id' | 'filename' | 'fileSize' | 'contentHash'>

/** A page at a time, by id: `after` is the last document of the page before. */
export const documentsFromNowhere = (organizationId: string, projectId: string, { ids, after, limit }: { ids: readonly string[] | null; after: string | null; limit: number }): Promise<FiledDocument[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ id: documents.id, filename: documents.filename, fileSize: documents.fileSize, contentHash: documents.contentHash })
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, organizationId),
          eq(documents.projectId, projectId),
          documentVisibleTo(internalRead('identity')),
          isNotNull(documents.fileId),
          isNotNull(documents.contentHash),
          ids ? inArray(documents.id, [...ids]) : undefined,
          after ? gt(documents.id, after) : undefined,
          notExists(getDb().select({ id: fileServerKeptFiles.id }).from(fileServerKeptFiles).where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.documentId, documents.id))))
        )
      )
      .orderBy(asc(documents.id))
      .limit(limit)
  )

export async function takeHold({ organizationId, projectId, pathKey }: KeptPlace, holder: string, heldUntil: Date, now: Date): Promise<boolean> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .insert(fileServerKeeps)
      .values({ organizationId, projectId, pathKey, holder, heldUntil })
      .onConflictDoUpdate({
        target: [fileServerKeeps.projectId, fileServerKeeps.pathKey],
        set: { holder, heldUntil },
        setWhere: lt(fileServerKeeps.heldUntil, now),
      })
      .returning({ holder: fileServerKeeps.holder })
  )
  return rows.length > 0
}

const heldBy = ({ organizationId, projectId, pathKey }: KeptPlace, holder: string) =>
  and(eq(fileServerKeeps.organizationId, organizationId), eq(fileServerKeeps.projectId, projectId), eq(fileServerKeeps.pathKey, pathKey), eq(fileServerKeeps.holder, holder))

export async function renewHold(place: KeptPlace, holder: string, heldUntil: Date): Promise<void> {
  await withTenant({ organizationId: place.organizationId }, () => getDb().update(fileServerKeeps).set({ heldUntil }).where(heldBy(place, holder)))
}

export async function releaseHold(place: KeptPlace, holder: string): Promise<void> {
  await withTenant({ organizationId: place.organizationId }, () => getDb().delete(fileServerKeeps).where(heldBy(place, holder)))
}
