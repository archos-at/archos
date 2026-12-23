import 'server-only'
import { and, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { isIfcFilename } from '@/lib/bim/types'
import { getDb } from '@/lib/db'
import { bimModels } from '@/lib/db/schema/bim'
import { cadModels, cadStates } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import { resolvePeople } from '@/lib/sharing/directory'
import { IN_FLIGHT_DOCUMENT_STATUSES } from './document-status'
import type { InFlight } from './in-flight'
import type { ModelCopy } from './model-copy'

interface FileRow {
  id: string
  status: string
  filename: string
  publishedVersionId: string | null
  inFlight?: InFlight | null
}

async function modelsRead(organizationId: string, documentIds: readonly string[]): Promise<ReadonlySet<string>> {
  if (documentIds.length === 0) return new Set()
  const rows = await getDb()
    .select({ documentId: bimModels.documentId })
    .from(bimModels)
    .where(
      and(
        eq(bimModels.organizationId, organizationId),
        inArray(bimModels.documentId, [...documentIds]),
        eq(bimModels.status, 'ready'),
        isNull(bimModels.newerVersion)
      )
    )
  return new Set(rows.map(({ documentId }) => documentId))
}

async function newestCopies(organizationId: string, documentIds: readonly string[]) {
  const rows = await getDb()
    .selectDistinctOn([cadStates.modelId], {
      documentId: cadModels.documentId,
      versionId: cadStates.versionId,
      at: cadStates.createdAt,
      by: cadStates.createdBy,
    })
    .from(cadStates)
    .innerJoin(cadModels, and(eq(cadModels.id, cadStates.modelId), eq(cadModels.projectId, cadStates.projectId)))
    .where(
      and(
        eq(cadStates.organizationId, organizationId),
        eq(cadModels.organizationId, organizationId),
        inArray(cadModels.documentId, [...documentIds]),
        isNotNull(cadStates.versionId)
      )
    )
    .orderBy(cadStates.modelId, desc(cadStates.createdAt))
  return new Map(rows.map((row) => [row.documentId, row]))
}

/** Of the versions of a model file those that came by themselves from a model somebody had open, and when. */
export async function versionsCopiedAt(
  organizationId: string,
  document: { filename: string },
  versions: readonly { id: string }[]
): Promise<ReadonlyMap<string, Date>> {
  if (!isIfcFilename(document.filename) || versions.length === 0) return new Map()
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ versionId: cadStates.versionId, at: cadStates.createdAt })
      .from(cadStates)
      .where(and(eq(cadStates.organizationId, organizationId), inArray(cadStates.versionId, versions.map(({ id }) => id))))
  )
  return new Map(rows.flatMap(({ versionId, at }) => (versionId ? [[versionId, at] as const] : [])))
}

/** What a model file is beyond its text: readable as a building already, and the copy of a model somebody has open. */
export async function withModelFacts<Row extends FileRow>(
  organizationId: string,
  rows: readonly Row[]
): Promise<(Row & { modelCopy: ModelCopy | null })[]> {
  const files = rows.filter(({ filename }) => isIfcFilename(filename))
  if (files.length === 0) return rows.map((row) => ({ ...row, modelCopy: null }))
  const inFlight = files.filter(({ status }) => IN_FLIGHT_DOCUMENT_STATUSES.has(status))
  const [read, copies] = await withTenant({ organizationId }, () =>
    Promise.all([
      modelsRead(organizationId, inFlight.map(({ id }) => id)),
      newestCopies(organizationId, files.map(({ id }) => id)),
    ])
  )
  const people = await resolvePeople(organizationId, [...new Set([...copies.values()].map(({ by }) => by))])
  return rows.map((row) => {
    const copy = copies.get(row.id)
    const isPublished = copy !== undefined && copy.versionId === row.publishedVersionId
    return {
      ...row,
      ...(read.has(row.id) && { inFlight: { stage: 'model-read' } as const }),
      modelCopy: isPublished ? { at: copy.at.toISOString(), by: people.get(copy.by)?.name ?? null } : null,
    }
  })
}
