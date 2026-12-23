import 'server-only'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import { forgetBlobs, readBlob, storeBlob } from '@/lib/files/blobs'
import { fileOf } from '@/lib/documents/file-of'
import { files } from '@/lib/files/client'
import { declareDocuments } from '@/lib/files/declaration'
import type { FilesPriority } from '@/lib/files-contract/types.generated'
import { completeBimModel, failBimModel, startBimModel, type BimModelFiles } from './extraction-repository'
import { queueModelPicture } from './model-picture-store'
import { IfcArchiveError, unwrapIfcArchive } from './ifc-archive'
import { isIfcFilename, maxIfcBytesFrom, type ElementBounds } from './types'

export const MAX_IFC_BYTES = maxIfcBytesFrom(process.env)

const CONFIGURED_ELEMENT_LIMIT = Number(process.env.BIM_ELEMENT_LIMIT)
export const BIM_ELEMENT_LIMIT =
  Number.isFinite(CONFIGURED_ELEMENT_LIMIT) && CONFIGURED_ELEMENT_LIMIT > 0
    ? Math.trunc(CONFIGURED_ELEMENT_LIMIT)
    : 200_000

export const MODEL_SOURCE_TYPE = 'application/gzip'

export { isIfcFilename }

export interface BimExtractionInput {
  organizationId: string
  projectId: string | null
  documentId: string
  filename: string
  fileId: string
  priority: FilesPriority
}

export interface BimExtractionOutcome {
  modelId: string
  status: 'ready' | 'failed' | 'superseded'
  elementCount: number
  error?: string
}

class IfcTooLargeError extends Error {
  constructor(readonly bytes: number) {
    super(
      `Model is ${Math.round(bytes / 1024 / 1024)} MB, above the ` +
        `${Math.round(MAX_IFC_BYTES / 1024 / 1024)} MB extraction limit`
    )
    this.name = 'IfcTooLargeError'
  }
}

const asBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

async function uploadedModel(organizationId: string, fileId: string): Promise<{ home: string; buffer: ArrayBuffer }> {
  const file = await files.file(organizationId, fileId)
  if (!file) throw new Error('the model file is not stored')
  if (file.size > MAX_IFC_BYTES) throw new IfcTooLargeError(file.size)
  const bytes = await readBlob(organizationId, fileId)
  if (!bytes) throw new Error('the model file is not stored')
  return { home: file.home, buffer: asBuffer(bytes) }
}

async function storeSourceOrNone(organizationId: string, home: string, source: ArrayBuffer): Promise<string | null> {
  try {
    const bytes = await promisify(gzip)(new Uint8Array(source))
    return await storeBlob(organizationId, { home, contentType: MODEL_SOURCE_TYPE, bytes })
  } catch (error) {
    console.warn('[bim extraction] the model source was not stored:', error)
    return null
  }
}

const idsOf = (kept: Partial<BimModelFiles>): string[] =>
  [kept.indexFileId, kept.digestFileId, kept.sourceFileId].filter((id): id is string => typeof id === 'string')

/** A model whose shapes the kernel cannot read is still a model; its boxes are read again when a view on it is framed. */
async function readBoundsOrNone(source: ArrayBuffer): Promise<Map<number, ElementBounds> | null> {
  try {
    const { readElementBounds } = await import('./element-bounds')
    return await readElementBounds(new Uint8Array(source))
  } catch (error) {
    console.warn('[bim extraction] the element boxes were not read:', error)
    return null
  }
}

export async function runBimExtraction(input: BimExtractionInput): Promise<BimExtractionOutcome> {
  const { organizationId } = input
  const run = await startBimModel({ organizationId, projectId: input.projectId, documentId: input.documentId })
  const { modelId } = run
  await forgetBlobs(organizationId, run.replacedFiles)

  const { extractIfcModel, IfcExtractionError } = await import('./extract')
  const { buildModelDigest } = await import('./digest')

  const kept: Partial<BimModelFiles> = {}
  try {
    let uploaded: { home: string; buffer: ArrayBuffer }
    try {
      uploaded = await uploadedModel(organizationId, input.fileId)
    } catch (error) {
      if (error instanceof IfcTooLargeError) {
        throw new IfcExtractionError('parse-failed', error.message)
      }
      throw error
    }
    const { home } = uploaded

    const { bytes: source } = await unwrapIfcArchive(uploaded.buffer, MAX_IFC_BYTES)

    const index = await extractIfcModel(source, input.filename, { elementLimit: BIM_ELEMENT_LIMIT })
    const { elements, ...summary } = index
    const digest = buildModelDigest(summary, elements, { filename: input.filename })

    kept.indexFileId = await storeBlob(organizationId, { home, contentType: 'application/json', bytes: Buffer.from(JSON.stringify(index)) })
    kept.digestFileId = await storeBlob(organizationId, { home, contentType: 'text/markdown', bytes: Buffer.from(digest, 'utf8') })
    kept.sourceFileId = await storeSourceOrNone(organizationId, home, source)

    const bounds = await readBoundsOrNone(source)
    const landed = await completeBimModel({
      run,
      organizationId,
      summary,
      elements,
      bounds,
      files: { indexFileId: kept.indexFileId, digestFileId: kept.digestFileId, sourceFileId: kept.sourceFileId },
    })
    if (!landed) {
      await forgetBlobs(organizationId, idsOf(kept))
      return { modelId, status: 'superseded', elementCount: 0 }
    }
    await forgetBlobs(organizationId, landed.replacedFiles)

    await declareDocuments(organizationId, [input.documentId], { priority: input.priority }).catch((error: unknown) =>
      console.warn('[bim extraction] the model’s document was not declared on its digest:', error)
    )

    await queueModelPicture(organizationId, input.documentId, run).catch((error: unknown) =>
      console.warn('[bim extraction] the model’s picture was not queued; the first card that shows it asks again:', error)
    )

    return { modelId, status: 'ready', elementCount: elements.length }
  } catch (error) {
    await forgetBlobs(organizationId, idsOf(kept))
    const reason =
      error instanceof IfcArchiveError
        ? `Das IFC-Archiv konnte nicht verarbeitet werden: ${error.message}`
        : error instanceof IfcExtractionError
          ? error.code === 'not-ifc'
            ? 'Die Datei ist keine gültige IFC-Datei (STEP/ISO-10303-21).'
            : `Das IFC-Modell konnte nicht gelesen werden: ${error.message}`
          : 'Das IFC-Modell konnte nicht verarbeitet werden.'
    const landed = await failBimModel(run, organizationId, reason).catch(() => undefined)
    if (landed === false) return { modelId, status: 'superseded', elementCount: 0 }
    return { modelId, status: 'failed', elementCount: 0, error: reason }
  }
}

export interface ModelSource {
  organizationId: string
  sourceFileId: string | null
  fileId: string | null
}

/** The model's IFC as its extraction read it: the stored copy beside it, or the upload unwrapped again. */
export async function readModelSource(model: ModelSource): Promise<ArrayBuffer> {
  const stored = model.sourceFileId ? await readBlob(model.organizationId, model.sourceFileId).catch(() => null) : null
  if (stored) return asBuffer(await promisify(gunzip)(stored))
  const { buffer } = await uploadedModel(model.organizationId, fileOf(model))
  const { bytes } = await unwrapIfcArchive(buffer, MAX_IFC_BYTES)
  return bytes
}
