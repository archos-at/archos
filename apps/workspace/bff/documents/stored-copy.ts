import 'server-only'
import type { Document } from '@/lib/db/schema/documents'
import { files } from '@/lib/files/client'
import { UNKNOWN_CONTENT_TYPE } from '@/lib/storage/admission'
import { answered } from './file-answers'
import { fileOf } from './file-of'

export async function storedFileOf(
  document: Pick<Document, 'organizationId' | 'fileId' | 'contentType'>,
  name: string
): Promise<File> {
  const stored = await answered(files.bytes(document.organizationId, fileOf(document)))
  return new File([await stored.arrayBuffer()], name, {
    type: document.contentType ?? stored.headers.get('content-type') ?? UNKNOWN_CONTENT_TYPE,
  })
}
