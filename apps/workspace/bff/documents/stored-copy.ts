import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import type { Document } from '@/lib/db/schema/documents'
import { files, FilesRefusal } from '@/lib/files/client'
import { UNKNOWN_CONTENT_TYPE } from '@/lib/storage/admission'

export async function storedFileOf(
  document: Pick<Document, 'organizationId' | 'fileId' | 'contentType'>,
  name: string
): Promise<File> {
  const stored = await files.bytes(document.organizationId, document.fileId).catch((error: unknown) => {
    if (error instanceof FilesRefusal && error.refused.error === 'no_such_file') {
      throw new NotFoundError('The file’s stored bytes could not be read.')
    }
    throw error
  })
  return new File([await stored.arrayBuffer()], name, {
    type: document.contentType ?? stored.headers.get('content-type') ?? UNKNOWN_CONTENT_TYPE,
  })
}
