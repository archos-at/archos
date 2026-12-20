import 'server-only'
import { InsufficientStorageError, PayloadTooLargeError } from '@/lib/api/errors'
import { bestEffort } from '@/lib/best-effort'
import type { NewDocument } from '@/lib/db/schema/documents'
import { insertDocument } from '@/lib/documents/repository'
import { documentShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { files, FilesRefusal } from '@/lib/files/client'
import { homeOf, type Housed } from '@/lib/files/home'
import type { FilesFile } from '@/lib/files-contract/types.generated'
import { getStorageQuotaBytes, STORAGE_QUOTA_EXCEEDED_MESSAGE } from './service'

export interface StoredFile {
  fileId: string
  fileSize: number
  contentHash: string
  contentType: string
}

export const UNKNOWN_CONTENT_TYPE = 'application/octet-stream'

export function contentHashOf(sha256: string): string {
  return `sha256:${sha256}`
}

function storedAs(file: FilesFile): StoredFile {
  return { fileId: file.id, fileSize: file.size, contentHash: contentHashOf(file.sha256), contentType: file.media }
}

async function admitted(
  stored: (limit: number | undefined) => Promise<FilesFile>,
  organizationId: string,
  requestedBytes: number,
  releasedBytes = 0,
): Promise<StoredFile> {
  const quotaBytes = await getStorageQuotaBytes(organizationId)
  try {
    return storedAs(await stored(quotaBytes === null ? undefined : quotaBytes + releasedBytes))
  } catch (error) {
    if (!(error instanceof FilesRefusal)) throw error
    if (error.refused.error === 'over_limit') {
      throw new InsufficientStorageError(STORAGE_QUOTA_EXCEEDED_MESSAGE, {
        quotaBytes: quotaBytes ?? 0,
        usedBytes: error.refused.used ?? 0,
        requestedBytes,
      })
    }
    if (error.refused.error === 'too_large') throw new PayloadTooLargeError()
    throw error
  }
}

export function storeFile(
  organizationId: string,
  housed: Housed,
  bytes: { body: Blob | Uint8Array; contentType: string | null },
  replacing: { releasedBytes: number } = { releasedBytes: 0 },
): Promise<StoredFile> {
  const length = bytes.body instanceof Blob ? bytes.body.size : bytes.body.byteLength
  return admitted(
    (limit) =>
      files.upload(organizationId, crypto.randomUUID(), {
        home: homeOf(housed),
        limit,
        contentType: bytes.contentType ?? UNKNOWN_CONTENT_TYPE,
        body: bytes.body instanceof Blob ? bytes.body : new Uint8Array(bytes.body),
      }),
    organizationId,
    length,
    replacing.releasedBytes,
  )
}

export function stageFile(
  organizationId: string,
  id: string,
  home: string,
  bytes: { body: ReadableStream<Uint8Array>; length: number; contentType: string },
): Promise<StoredFile> {
  return admitted(
    (limit) => files.upload(organizationId, id, { home, limit, contentType: bytes.contentType, body: bytes.body, length: bytes.length }),
    organizationId,
    bytes.length,
  )
}

export function copyFile(organizationId: string, housed: Housed, source: { fileId: string; fileSize: number }): Promise<StoredFile> {
  return admitted(
    (limit) => files.copy(organizationId, crypto.randomUUID(), { from: source.fileId, home: homeOf(housed), limit }),
    organizationId,
    source.fileSize,
  )
}

export async function forgetFile(organizationId: string, fileId: string): Promise<void> {
  await bestEffort(`forgetting file ${fileId}, which no row names`, () => files.forgetFile(organizationId, fileId))
}

export type AdmittedDocument = NewDocument & { fileId: string }

export async function admitDocument(values: AdmittedDocument): Promise<void> {
  await insertDocument(values)
  publishShelfChanged(
    values.organizationId,
    documentShelf({ scope: values.scope, projectId: values.projectId ?? null, ownerUserId: values.ownerUserId ?? null }),
  )
}

export async function admitOrForget(values: AdmittedDocument): Promise<void> {
  try {
    await admitDocument(values)
  } catch (error) {
    await forgetFile(values.organizationId, values.fileId)
    throw error
  }
}
