import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { resolvePeople } from '@/lib/sharing/directory'
import type { FiledState } from './types'

const filedAt = sql`coalesce(${documentVersions.publishedAt}, ${documentVersions.createdAt}, ${documents.createdAt})`.mapWith(documents.createdAt)
const filedBy = sql<string>`coalesce(${documentVersions.createdBy}, ${documents.createdBy})`

/** The state each file stands at: its published version, or the file itself where it was filed once and never again. */
export async function filedStates(organizationId: string, documentIds: readonly string[]): Promise<Map<string, FiledState>> {
  if (documentIds.length === 0) return new Map()
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ documentId: documents.id, version: documentVersions.versionNumber, at: filedAt, by: filedBy })
      .from(documents)
      .leftJoin(
        documentVersions,
        and(
          eq(documentVersions.id, documents.publishedVersionId),
          eq(documentVersions.documentId, documents.id),
          eq(documentVersions.organizationId, organizationId)
        )
      )
      .where(and(eq(documents.organizationId, organizationId), inArray(documents.id, [...documentIds])))
  )
  const people = await resolvePeople(organizationId, [...new Set(rows.map((row) => row.by))])
  return new Map(
    rows.map(({ documentId, version, at, by }) => [
      documentId,
      { version: version ?? 1, at: at.toISOString(), by: people.get(by)?.name ?? null },
    ])
  )
}

/** Adds to models the caller may read the state each one is of. */
export async function withFiledState<Model extends { documentId: string }>(
  organizationId: string,
  models: readonly Model[]
): Promise<(Model & { filed: FiledState | null })[]> {
  const states = await filedStates(organizationId, models.map((model) => model.documentId))
  return models.map((model) => ({ ...model, filed: states.get(model.documentId) ?? null }))
}
