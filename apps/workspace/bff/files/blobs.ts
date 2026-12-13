import { randomUUID } from 'node:crypto'
import { FilesRefusal, files } from './client'
import { homeOf } from './home'

export const FEEDBACK_HOME = 'feedback'

export const projectHome = (projectId: string): string =>
  homeOf({ scope: 'project', projectId, conversationId: null, ownerUserId: null })

export interface NewBlob {
  home: string
  contentType: string
  bytes: Uint8Array
}

export async function storeBlob(organizationId: string, blob: NewBlob): Promise<string> {
  const id = randomUUID()
  await files.upload(organizationId, id, {
    home: blob.home,
    contentType: blob.contentType,
    body: blob.bytes as BodyInit,
    length: blob.bytes.byteLength,
  })
  return id
}

export async function readBlob(organizationId: string, fileId: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await (await files.bytes(organizationId, fileId)).arrayBuffer())
  } catch (error) {
    if (error instanceof FilesRefusal && error.refused.error === 'no_such_file') return null
    throw error
  }
}

export async function forgetBlobs(organizationId: string, fileIds: readonly string[]): Promise<string[]> {
  const kept: string[] = []
  for (const id of fileIds) {
    try {
      await files.forgetFile(organizationId, id)
    } catch {
      kept.push(id)
    }
  }
  return kept
}
