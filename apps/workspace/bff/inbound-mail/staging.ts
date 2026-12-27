import 'server-only'
import { forgetBlobs, projectHome, readBlob } from '@/lib/files/blobs'
import { files } from '@/lib/files/client'

export const RAW_MESSAGE_CONTENT_TYPE = 'message/rfc822'

export interface StagedFile {
  organizationId: string
  projectId: string
  fileId: string
}

export async function putRawMessage(staged: StagedFile, body: ReadableStream<Uint8Array>, length: number): Promise<void> {
  await files.upload(staged.organizationId, staged.fileId, {
    home: projectHome(staged.projectId),
    contentType: RAW_MESSAGE_CONTENT_TYPE,
    body,
    length,
  })
}

export async function putStagedObject(staged: StagedFile, body: Uint8Array, contentType: string): Promise<void> {
  await files.upload(staged.organizationId, staged.fileId, {
    home: projectHome(staged.projectId),
    contentType,
    body: body as BodyInit,
    length: body.byteLength,
  })
}

export async function readStagedObjectIfHeld(organizationId: string, fileId: string): Promise<Uint8Array | null> {
  return readBlob(organizationId, fileId)
}

export async function readStagedObject(organizationId: string, fileId: string): Promise<Uint8Array> {
  const bytes = await readBlob(organizationId, fileId)
  if (!bytes) throw new Error(`staged file ${fileId} is no longer held`)
  return bytes
}

export function eraseStagedObjects(organizationId: string, fileIds: readonly string[]): Promise<string[]> {
  return forgetBlobs(organizationId, fileIds)
}
