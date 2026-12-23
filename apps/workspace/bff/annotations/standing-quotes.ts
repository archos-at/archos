import 'server-only'
import { bestEffort } from '@/lib/best-effort'
import type { Document } from '@/lib/db/schema/documents'
import { versionBytesPassedScreening } from '@/lib/documents/document-reader'
import { answered, firstBytes } from '@/lib/documents/file-answers'
import { fileOf } from '@/lib/documents/file-of'
import { surfaceOf } from '@/lib/documents/file-surface'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { files } from '@/lib/files/client'
import { isPage } from '@/lib/pages/page-document'
import { decodeTextBytes } from '@/lib/text/decode-text'
import { passageFinder } from './find-passage'
import { wordsOfMarkdown } from './document-words'
import type { Passage } from './passage-wire'

const MOST_BYTES_READ = 1024 * 1024

async function shownTextOf(document: Document, versionId: string): Promise<string | null> {
  if (surfaceOf(document).kind !== 'text') return null
  const version = await findDocumentVersion(versionId, document.id, document.organizationId)
  if (!version || !versionBytesPassedScreening(document, version)) return null
  const answer = await answered(files.bytes(document.organizationId, fileOf(version), { range: `bytes=0-${MOST_BYTES_READ}` }))
  const bytes = await firstBytes(answer, MOST_BYTES_READ + 1)
  return decodeTextBytes(bytes, { truncated: bytes.byteLength > MOST_BYTES_READ }).text
}

export async function quotesStandingIn(document: Document, versionId: string): Promise<(passage: Passage) => boolean> {
  const text = await bestEffort(`reading the text of version ${versionId}`, () => shownTextOf(document, versionId))
  if (text === null) return () => false
  const finders = [passageFinder(text), ...(isPage(document) ? [passageFinder(wordsOfMarkdown(text))] : [])]
  return (passage) => finders.some((places) => places(passage).length > 0)
}
