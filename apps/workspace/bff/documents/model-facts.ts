import 'server-only'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { isIfcFilename } from '@/lib/bim/types'
import { withStandings } from '@/lib/cad/states/model-standing'
import { listModelsOfDocuments } from '@/lib/cad/states/state-repository'
import { getDb } from '@/lib/db'
import { bimModels } from '@/lib/db/schema/bim'
import { cadStates } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import { IN_FLIGHT_DOCUMENT_STATUSES } from './document-status'
import type { InFlight } from './in-flight'
import type { ModelCopy } from './model-copy'

interface FileRow {
  id: string
  status: string
  filename: string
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

/** What a model file is beyond its text: readable as a building already, and the copy of a model somebody has open, however it stands. */
export async function withModelFacts<Row extends FileRow>(
  organizationId: string,
  rows: readonly Row[]
): Promise<(Row & { modelCopy: ModelCopy | null })[]> {
  const files = rows.filter(({ filename }) => isIfcFilename(filename))
  if (files.length === 0) return rows.map((row) => ({ ...row, modelCopy: null }))
  const inFlight = files.filter(({ status }) => IN_FLIGHT_DOCUMENT_STATUSES.has(status))
  const [read, models] = await Promise.all([
    withTenant({ organizationId }, () => modelsRead(organizationId, inFlight.map(({ id }) => id))),
    listModelsOfDocuments(organizationId, files.map(({ id }) => id)),
  ])
  const standings = await withStandings(
    organizationId,
    models.flatMap(({ model, newest }) => (model.documentId ? [{ model, newest, documentId: model.documentId }] : []))
  )
  const copies = new Map(standings.map(({ model, documentId, standing }) => [documentId, { name: model.name, standing }]))
  return rows.map((row) => ({
    ...row,
    ...(read.has(row.id) && { inFlight: { stage: 'model-read' } as const }),
    modelCopy: copies.get(row.id) ?? null,
  }))
}
