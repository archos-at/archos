import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { cadStates } from '@/lib/db/schema/cad'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import { withTenant } from '@/lib/db/tenant-context'
import { resolvePeople } from '@/lib/sharing/directory'
import type { BimModelHeader } from './model-queries'
import { modelListReader } from './model-service'
import type { FiledState } from './types'

const copiedOrFiledAt = sql`coalesce(${cadStates.createdAt}, ${documentVersions.publishedAt}, ${documentVersions.createdAt}, ${documents.createdAt})`.mapWith(documents.createdAt)
const ofItsState = and(eq(cadStates.versionId, documentVersions.id), eq(cadStates.organizationId, documentVersions.organizationId))
const filedBy = sql<string>`coalesce(${documentVersions.createdBy}, ${documents.createdBy})`
const cameByItself = sql<boolean>`${cadStates.id} IS NOT NULL`.mapWith(Boolean)

type Read = Pick<BimModelHeader, 'documentId' | 'extractedAt' | 'newerVersion'>
type Filed = { version: number | null; at: Date; by: string; copied: boolean }

/** Of the versions of a file the one a model was read from, while a newer one is not read yet. */
async function versionsRead(organizationId: string, reader: DocumentReader, models: readonly Read[]): Promise<Map<string, Filed>> {
  if (models.length === 0) return new Map()
  const rows = await getDb()
    .select({ documentId: documents.id, version: documentVersions.versionNumber, at: copiedOrFiledAt, by: filedBy, copied: cameByItself })
    .from(documentVersions)
    .innerJoin(documents, and(eq(documents.id, documentVersions.documentId), eq(documents.organizationId, organizationId)))
    .leftJoin(cadStates, ofItsState)
    .where(
      and(
        eq(documentVersions.organizationId, organizationId),
        documentVisibleTo(reader),
        inArray(documentVersions.documentId, models.map((model) => model.documentId)),
        inArray(documentVersions.state, ['published', 'superseded'])
      )
    )
    .orderBy(desc(documentVersions.versionNumber))
  return new Map(
    models.flatMap(({ documentId, extractedAt }) => {
      const versions = rows.filter((row) => row.documentId === documentId)
      const read = versions.find(({ at }) => extractedAt !== null && at <= extractedAt) ?? versions.at(-1)
      return read ? [[documentId, read] as const] : []
    })
  )
}

/** The state each model shows: of its file's published version, or of an older one while the published one is not read yet. */
export async function filedStates(organizationId: string, reader: DocumentReader, models: readonly Read[]): Promise<Map<string, FiledState>> {
  if (models.length === 0) return new Map()
  const states = await withTenant({ organizationId }, async () => {
    const published = await getDb()
      .select({ documentId: documents.id, version: documentVersions.versionNumber, at: copiedOrFiledAt, by: filedBy, copied: cameByItself })
      .from(documents)
      .leftJoin(
        documentVersions,
        and(
          eq(documentVersions.id, documents.publishedVersionId),
          eq(documentVersions.documentId, documents.id),
          eq(documentVersions.organizationId, organizationId)
        )
      )
      .leftJoin(cadStates, ofItsState)
      .where(and(eq(documents.organizationId, organizationId), documentVisibleTo(reader), inArray(documents.id, models.map((model) => model.documentId))))
    const behind = await versionsRead(organizationId, reader, models.filter((model) => model.newerVersion !== null))
    return new Map<string, Filed>([...published.map((row) => [row.documentId, row] as const), ...behind])
  })
  const people = await resolvePeople(organizationId, [...new Set([...states.values()].map(({ by }) => by))])
  return new Map(
    [...states].map(([documentId, { version, at, by, copied }]) => [
      documentId,
      { version: version ?? 1, at: at.toISOString(), by: people.get(by)?.name ?? null, copied },
    ])
  )
}

/** Adds to models the state each one is of. */
export async function withFiledState<Model extends Read>(
  session: AuthorizedSession,
  projectId: string,
  models: readonly Model[]
): Promise<(Model & { filed: FiledState | null })[]> {
  const states = await filedStates(session.organizationId, await modelListReader(session, projectId), models)
  return models.map((model) => ({ ...model, filed: states.get(model.documentId) ?? null }))
}
