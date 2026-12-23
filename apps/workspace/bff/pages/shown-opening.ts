import 'server-only'
import type { Document } from '@/lib/db/schema/documents'
import { draftWriter } from '@/lib/documents/draft-writer'
import { answered, firstBytes } from '@/lib/documents/file-answers'
import { files } from '@/lib/files/client'
import { decodeTextBytes } from '@/lib/text/decode-text'
import type { PageOpening } from './opening-wire'
import { openingOf } from './page-opening'
import { maskedForAgent } from './screening'
import { workingCopyOf } from './working-copy'

const READ_BYTES = 12_000

export async function shownOpening(document: Document): Promise<PageOpening> {
  const { organizationId } = document
  const { fileId } = await workingCopyOf(document)
  const start = await firstBytes(await answered(files.bytes(organizationId, fileId)), READ_BYTES)
  const { text } = decodeTextBytes(start, { truncated: start.length === READ_BYTES })
  const writer = await draftWriter()
  return openingOf(writer.by === 'person' ? text : await maskedForAgent(organizationId, text))
}
