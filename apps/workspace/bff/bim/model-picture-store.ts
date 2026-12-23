import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'
import { v5 as uuidv5 } from 'uuid'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { bimModels } from '@/lib/db/schema/bim'
import { internalRead } from '@/lib/documents/document-reader'
import { fileOf } from '@/lib/documents/file-of'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { forgetBlobs, storeBlob } from '@/lib/files/blobs'
import { files } from '@/lib/files/client'
import { enqueueJobIfAbsent } from '@/lib/jobs-queue/enqueue'
import type { ModelPicturePayload } from '@/lib/jobs-queue/types'
import { drawModel } from './model-picture'
import { partsOf, unpacked } from './model-shape'
import { modelShape } from './model-shape-store'
import { readShapePart } from './model-shape-wire'

export const MODEL_PICTURE_TYPE = 'image/webp'
const SIZE = { width: 800, height: 450 }

/** `to_draw`: the model is read and its picture is not made yet. `none`: there is no picture to wait for. */
export type ModelPicture = { state: 'drawn'; fileId: string } | { state: 'to_draw'; modelId: string; runId: string | null } | { state: 'none' }

export async function pictureOfDocument(organizationId: string, documentId: string): Promise<ModelPicture> {
  const [model] = await withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: bimModels.id,
        status: bimModels.status,
        newerVersion: bimModels.newerVersion,
        runId: bimModels.runId,
        fileId: bimModels.pictureFileId,
        drawn: bimModels.pictureDrawn,
      })
      .from(bimModels)
      .where(and(eq(bimModels.documentId, documentId), eq(bimModels.organizationId, organizationId)))
      .limit(1),
  )
  if (model?.fileId) return { state: 'drawn', fileId: model.fileId }
  const isSettled = model?.status === 'ready' && model.newerVersion !== 'reading'
  return isSettled && !model.drawn ? { state: 'to_draw', modelId: model.id, runId: model.runId } : { state: 'none' }
}

export async function queueModelPicture(organizationId: string, documentId: string, model: { modelId: string; runId: string | null }): Promise<void> {
  const payload: ModelPicturePayload = { modelId: model.modelId, documentId, runId: model.runId }
  const jobId = uuidv5(`grid:model-picture:${model.modelId}:${model.runId ?? ''}`, uuidv5.URL)
  await withTenant({ organizationId }, () => enqueueJobIfAbsent({ kind: 'model_picture', organizationId, payload, jobId }))
}

export async function pictureOfShape(shape: Uint8Array): Promise<Uint8Array | null> {
  const picture = drawModel(partsOf(shape).map((part) => readShapePart(unpacked(part))), SIZE)
  if (!picture) return null
  const { default: sharp } = await import('sharp')
  const { width, height, rgba } = picture
  return sharp(rgba, { raw: { width, height, channels: 4 } }).resize(SIZE.width, SIZE.height).webp({ quality: 82 }).toBuffer()
}

/** Draws a model and keeps the picture beside it, unless the model was read anew in the meantime. */
export async function runModelPictureJob(organizationId: string, { modelId, documentId, runId }: ModelPicturePayload): Promise<void> {
  const asked = await pictureOfDocument(organizationId, documentId)
  if (asked.state !== 'to_draw' || asked.modelId !== modelId || asked.runId !== runId) return
  const document = await findDocumentInOrg(documentId, organizationId, internalRead('ingest'))
  if (!document) return
  const picture = await pictureOfShape(await modelShape({ modelId, organizationId, fileId: fileOf(document) }))
  const home = picture ? (await files.file(organizationId, fileOf(document)))?.home : null
  const fileId = picture && home ? await storeBlob(organizationId, { home, contentType: MODEL_PICTURE_TYPE, bytes: picture }) : null
  const landed = await withTenant({ organizationId }, () =>
    getDb()
      .update(bimModels)
      .set({ pictureFileId: fileId, pictureDrawn: true })
      .where(
        and(
          eq(bimModels.id, modelId),
          eq(bimModels.organizationId, organizationId),
          eq(bimModels.status, 'ready'),
          eq(bimModels.pictureDrawn, false),
          runId === null ? isNull(bimModels.runId) : eq(bimModels.runId, runId),
        ),
      )
      .returning({ id: bimModels.id }),
  )
  if (landed.length === 0 && fileId) await forgetBlobs(organizationId, [fileId])
}
