import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { bimElements, bimModels } from '@/lib/db/schema/bim'
import { files } from '@/lib/files/client'
import { forgetBlobs, readBlob, storeBlob } from '@/lib/files/blobs'
import { elementScope } from './element-queries'
import { bound, meshesOf, shapeParts, type ShapedElement } from './model-shape'
import type { ModelSourceRef } from './model-bounds'

const SHAPE_TYPE = 'application/octet-stream'

async function filesOfModel({ modelId, organizationId }: ModelSourceRef): Promise<{ shapeFileId: string | null; sourceFileId: string | null }> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ shapeFileId: bimModels.shapeFileId, sourceFileId: bimModels.sourceFileId })
      .from(bimModels)
      .where(and(eq(bimModels.id, modelId), eq(bimModels.organizationId, organizationId)))
      .limit(1),
  )
  return rows[0] ?? { shapeFileId: null, sourceFileId: null }
}

async function shapedElements({ modelId, organizationId }: ModelSourceRef): Promise<Map<number, ShapedElement>> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({
        expressId: bimElements.expressId,
        globalId: bimElements.globalId,
        ifcType: bimElements.ifcType,
        name: bimElements.name,
        storeyName: bimElements.storeyName,
      })
      .from(bimElements)
      .where(elementScope(modelId, organizationId)),
  )
  return new Map(rows.map(({ expressId, ...element }) => [expressId, element]))
}

/** Keeps the shape beside the model, unless another reader kept one first or the model was read anew in the meantime. */
async function kept(model: ModelSourceRef, sourceFileId: string | null, shape: Uint8Array): Promise<void> {
  const { modelId, organizationId } = model
  const near = sourceFileId ?? model.fileId
  const file = near ? await files.file(organizationId, near) : null
  if (!file) return
  const shapeFileId = await storeBlob(organizationId, { home: file.home, contentType: SHAPE_TYPE, bytes: shape })
  const landed = await withTenant({ organizationId }, () =>
    getDb()
      .update(bimModels)
      .set({ shapeFileId })
      .where(
        and(
          eq(bimModels.id, modelId),
          eq(bimModels.organizationId, organizationId),
          eq(bimModels.status, 'ready'),
          isNull(bimModels.shapeFileId),
          sourceFileId === null ? isNull(bimModels.sourceFileId) : eq(bimModels.sourceFileId, sourceFileId),
        ),
      )
      .returning({ id: bimModels.id }),
  )
  if (landed.length === 0) await forgetBlobs(organizationId, [shapeFileId])
}

/** The model as it is drawn, read from its IFC the first time someone looks at it. */
export async function modelShape(model: ModelSourceRef): Promise<Uint8Array> {
  const { shapeFileId, sourceFileId } = await filesOfModel(model)
  const stored = shapeFileId ? await readBlob(model.organizationId, shapeFileId) : null
  if (stored) return stored
  const { readModelSource } = await import('./service')
  const source = await readModelSource({ organizationId: model.organizationId, fileId: model.fileId, sourceFileId })
  const [meshes, elements] = await Promise.all([meshesOf(new Uint8Array(source)), shapedElements(model)])
  const shape = bound(shapeParts(meshes, elements))
  await kept(model, sourceFileId, shape).catch((error: unknown) => console.warn('[bim shape] the shape of a model was not kept:', error))
  return shape
}
