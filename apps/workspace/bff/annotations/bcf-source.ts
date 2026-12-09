import 'server-only'
import { PayloadTooLargeError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isBcfFilename } from '@/lib/bim/types'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { readBlob } from '@/lib/files/blobs'

export interface BcfUpload {
  name: string
  bytes: Uint8Array
}

export interface BcfDocumentSource {
  sourceDocumentId: string
}

export type BcfSource = BcfUpload | BcfDocumentSource

const refused = (message: string, reason: string) => new UnprocessableError(message, { field: 'sourceDocumentId', reason })

export async function bcfBytesOf(
  session: AuthorizedSession,
  model: Pick<Document, 'projectId'>,
  source: BcfSource,
  maxBytes: number
): Promise<BcfUpload> {
  if (!('sourceDocumentId' in source)) return source
  const file = await getAccessibleDocument(session, source.sourceDocumentId, 'read')
  if (file.projectId === null || file.projectId !== model.projectId) {
    throw refused('The BCF file must be a document of the model’s own project.', 'other-project')
  }
  if (!isBcfFilename(file.filename)) throw refused('Only a .bcfzip or .bcf document brings topics onto a model.', 'not-bcf')
  if (file.status === 'quarantined') {
    throw refused('The upload screening holds this file back. Bring it onto the model once it is released.', 'held')
  }
  if ((file.fileSize ?? 0) > maxBytes) throw new PayloadTooLargeError(maxBytes)
  const bytes = file.fileId ? await readBlob(session.organizationId, file.fileId) : null
  if (!bytes) throw refused('The BCF file is missing from storage. Upload it again.', 'gone')
  return { name: file.filename, bytes }
}
