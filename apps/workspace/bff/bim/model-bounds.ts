import 'server-only'
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { bimElements, bimModels } from '@/lib/db/schema/bim'
import { unionBox, type WorldBox } from '@/lib/annotations/view-frame'
import { boundsBox } from './element-bounds'
import { BIM_ELEMENT_PAGE_LIMIT, elementScope } from './element-queries'
import type { ElementBounds } from './types'

const WRITE_BATCH = 2_000

export interface ModelSourceRef {
  modelId: string
  organizationId: string
  fileId: string | null
}

async function boundsState(modelId: string, organizationId: string): Promise<{ boundsRead: boolean; sourceFileId: string | null }> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ boundsRead: bimModels.boundsRead, sourceFileId: bimModels.sourceFileId })
      .from(bimModels)
      .where(and(eq(bimModels.id, modelId), eq(bimModels.organizationId, organizationId)))
      .limit(1)
  )
  return rows[0] ?? { boundsRead: false, sourceFileId: null }
}

/** Writes the boxes of a model read before they were stored, from its stored source; once per model. */
export async function ensureModelBounds(model: ModelSourceRef): Promise<void> {
  const state = await boundsState(model.modelId, model.organizationId)
  if (state.boundsRead) return
  const { readModelSource } = await import('./service')
  const { readElementBounds } = await import('./element-bounds')
  const source = await readModelSource({ organizationId: model.organizationId, fileId: model.fileId, sourceFileId: state.sourceFileId })
  const bounds = await readElementBounds(new Uint8Array(source))
  await storeModelBounds(model.modelId, model.organizationId, bounds)
}

export async function storeModelBounds(modelId: string, organizationId: string, bounds: ReadonlyMap<number, ElementBounds>): Promise<void> {
  const rows = [...bounds].map(([expressId, box]) => ({ express_id: expressId, bounds: box }))
  await withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      for (let at = 0; at < rows.length; at += WRITE_BATCH) {
        const batch = JSON.stringify(rows.slice(at, at + WRITE_BATCH))
        await tx.execute(sql`
          UPDATE ${bimElements} AS e SET bounds = v.bounds
          FROM jsonb_to_recordset(${batch}::jsonb) AS v(express_id integer, bounds jsonb)
          WHERE e.model_id = ${modelId}::uuid AND e.express_id = v.express_id`)
      }
      await tx
        .update(bimModels)
        .set({ boundsRead: true })
        .where(and(eq(bimModels.id, modelId), eq(bimModels.organizationId, organizationId)))
    })
  )
}

async function elementBoxes(modelId: string, organizationId: string, globalIds: readonly string[]): Promise<WorldBox[]> {
  const boxes: WorldBox[] = []
  for (let at = 0; at < globalIds.length; at += BIM_ELEMENT_PAGE_LIMIT) {
    const rows = await withTenant({ organizationId }, () =>
      getDb()
        .select({ bounds: bimElements.bounds })
        .from(bimElements)
        .where(
          and(
            elementScope(modelId, organizationId),
            inArray(bimElements.globalId, globalIds.slice(at, at + BIM_ELEMENT_PAGE_LIMIT)),
            isNotNull(bimElements.bounds)
          )
        )
    )
    for (const row of rows) if (row.bounds) boxes.push(boundsBox(row.bounds))
  }
  return boxes
}

async function wholeModelBox(modelId: string, organizationId: string): Promise<WorldBox | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({
        minX: sql<number | null>`min((${bimElements.bounds}->>0)::float8)`,
        minY: sql<number | null>`min((${bimElements.bounds}->>1)::float8)`,
        minZ: sql<number | null>`min((${bimElements.bounds}->>2)::float8)`,
        maxX: sql<number | null>`max((${bimElements.bounds}->>3)::float8)`,
        maxY: sql<number | null>`max((${bimElements.bounds}->>4)::float8)`,
        maxZ: sql<number | null>`max((${bimElements.bounds}->>5)::float8)`,
      })
      .from(bimElements)
      .where(and(elementScope(modelId, organizationId), isNotNull(bimElements.bounds)))
  )
  const row = rows[0]
  if (!row || row.minX === null || row.minY === null || row.minZ === null || row.maxX === null || row.maxY === null || row.maxZ === null) {
    return null
  }
  return {
    min: { x: Number(row.minX), y: Number(row.minY), z: Number(row.minZ) },
    max: { x: Number(row.maxX), y: Number(row.maxY), z: Number(row.maxZ) },
  }
}

/** The box a view of these elements frames: theirs, or the whole model's when none of them has a shape; null when the model has none. */
export async function selectionBox(model: ModelSourceRef, globalIds: readonly string[]): Promise<WorldBox | null> {
  await ensureModelBounds(model)
  return unionBox(await elementBoxes(model.modelId, model.organizationId, globalIds)) ?? wholeModelBox(model.modelId, model.organizationId)
}
