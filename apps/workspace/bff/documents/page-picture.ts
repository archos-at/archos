import 'server-only'
import { admitHandOver } from '@/lib/agent-api/acting-session'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { files } from '@/lib/files/client'
import { getAccessibleDocument } from './access'
import { answered, passedOn } from './file-answers'
import { fileOf } from './file-of'

export async function storedPagePicture(session: AuthorizedSession, documentId: string, page: number, longSide?: number): Promise<Response> {
  const doc = await getAccessibleDocument(session, documentId)
  const drawn = await answered(
    files.picture(doc.organizationId, fileOf(doc), page, longSide),
    () => new NotFoundError(`This document has no page ${page} that can be drawn`),
  )
  admitHandOver(doc.filename, drawn)
  await recordDocumentAccess(session, doc, 'preview')
  return passedOn(drawn, {
    'Content-Type': 'image/jpeg',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=300',
  })
}
