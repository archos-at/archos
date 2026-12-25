import 'server-only'
import { admitHandOver } from '@/lib/agent-api/acting-session'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { files } from '@/lib/files/client'
import { corpusStoredFile } from '@/lib/knowledge/corpus-files'
import { releasedCorpusDocument } from '@/lib/knowledge/released-corpus'
import { getAccessibleDocument } from './access'
import { answered, passedOn } from './file-answers'
import { fileOf } from './file-of'

const pictureResponse = (drawn: Response, cacheControl: string): Response =>
  passedOn(drawn, { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cacheControl })

const noSuchPage = (page: number) => () => new NotFoundError(`This document has no page ${page} that can be drawn`)

export async function storedPagePicture(session: AuthorizedSession, documentId: string, page: number, longSide?: number): Promise<Response> {
  const doc = await getAccessibleDocument(session, documentId)
  const drawn = await answered(files.picture(doc.organizationId, fileOf(doc), page, longSide), noSuchPage(page))
  admitHandOver(doc.filename, drawn)
  await recordDocumentAccess(session, doc, 'preview')
  return pictureResponse(drawn, 'private, max-age=300')
}

/** A page of a base-knowledge file released to the person's office; null when the id names none. */
export async function basePagePicture(organizationId: string, documentId: string, page: number, longSide?: number): Promise<Response | null> {
  const file = await releasedCorpusDocument(organizationId, documentId)
  if (!file) return null
  const { organizationId: corpus, fileId } = corpusStoredFile(file)
  if (fileId === null) throw noSuchPage(page)()
  return pictureResponse(await answered(files.picture(corpus, fileId, page, longSide), noSuchPage(page)), 'no-store')
}
