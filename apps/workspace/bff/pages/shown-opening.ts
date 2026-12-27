import 'server-only'
import type { Document } from '@/lib/db/schema/documents'
import { draftWriter } from '@/lib/documents/draft-writer'
import { answered, firstBytes } from '@/lib/documents/file-answers'
import { files } from '@/lib/files/client'
import { decodeTextBytes } from '@/lib/text/decode-text'
import { withoutCutCitation } from '@/lib/text/page-citations'
import type { PageOpening } from './opening-wire'
import { openingOf } from './page-opening'
import { maskedForAgent } from './screening'
import { readWorkingCopy } from './working-copy'

const READ_BYTES = 12_000

export async function shownOpening(document: Document): Promise<PageOpening> {
  const { organizationId } = document
  const start = await readWorkingCopy(document, async ({ fileId }) => firstBytes(await answered(files.bytes(organizationId, fileId)), READ_BYTES))
  const isCut = start.length === READ_BYTES
  const decoded = decodeTextBytes(start, { truncated: isCut }).text
  const text = isCut ? withoutCutCitation(decoded) : decoded
  const writer = await draftWriter()
  return openingOf(writer.by === 'person' ? text : await maskedForAgent(organizationId, text))
}
