import 'server-only'
import { isAuthzRefusal, NotFoundError } from '@/lib/api/errors'
import { configuredAppOrigin } from '@/lib/app-origin'
import type { AuthorizedSession } from '@/lib/auth/types'
import { licensedCheckRefusal, licensedCopiesForAgent } from '@/lib/base-knowledge/door-guard'
import { isTextHeld } from '@/lib/base-knowledge/text-guard'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { corpusStoredFile } from '@/lib/knowledge/corpus-files'
import { releasedCorpusDocument, type ReleasedFile } from '@/lib/knowledge/released-corpus'
import { kindOfStored, placeFinder } from './find-place'
import { quoteHref } from './quote-href'
import type { CheckedQuote, PassageCheckRequest, PassageCheckResult } from './wire'

export async function documentOrNone(session: AuthorizedSession, id: string): Promise<Document | null> {
  try {
    return await getAccessibleDocument(session, id, 'read')
  } catch (error) {
    if (error instanceof NotFoundError || isAuthzRefusal(error)) return null
    throw error
  }
}

/** A quote whose id is no document of the person: a file of the base knowledge they can search, or nothing. */
async function inBaseKnowledge(
  session: AuthorizedSession,
  said: Pick<CheckedQuote, 'numbers' | 'documentId' | 'quote'>,
  page: number | undefined,
  placeOf: ReturnType<typeof placeFinder>,
): Promise<CheckedQuote> {
  const unknown = { ...said, name: said.documentId }
  let file: ReleasedFile | null
  try {
    file = await releasedCorpusDocument(session.organizationId, said.documentId)
  } catch {
    return { ...unknown, page, verdict: 'unread' }
  }
  if (!file) return { ...unknown, verdict: 'no-document' }
  return {
    ...said,
    name: file.displayTitle ?? file.fileName,
    kind: 'building_law',
    url: `${configuredAppOrigin() ?? ''}/api/knowledge-base/documents/${encodeURIComponent(file.fileName)}`,
    storedDocumentId: said.documentId,
    ...(await placeOf(corpusStoredFile(file), { page, quote: said.quote })),
  }
}

/** Whether each quote stands in the document it names, on which page and where on it. Compares characters; judges nothing. */
export async function checkPassages(session: AuthorizedSession, asked: PassageCheckRequest): Promise<PassageCheckResult> {
  const origin = configuredAppOrigin() ?? ''
  const licensed = await licensedCopiesForAgent(session, asked.quotes.map(({ documentId }) => documentId))
  const placeOf = placeFinder()

  /** A licensed copy tells an agent whether and on which page its words stand, never where on it; a held one is not compared. */
  async function ofLicensedCopy(document: Document, page: number | undefined, quote: string): Promise<Pick<CheckedQuote, 'verdict' | 'page' | 'reason'>> {
    if (await isTextHeld(session.organizationId, document.id)) return { verdict: 'unread', page }
    const refusal = await licensedCheckRefusal(session, document.id)
    if (refusal) return { verdict: 'not-checked', page, reason: refusal }
    const { verdict, page: found } = await placeOf(document, { page, quote })
    return { verdict, page: found }
  }

  const sources = await Promise.all(
    asked.quotes.map(async (one, index): Promise<CheckedQuote> => {
      const { documentId, quote, page } = one
      const said = { numbers: [one.number ?? index + 1], documentId, quote }
      const document = await documentOrNone(session, documentId)
      if (!document) return inBaseKnowledge(session, said, page, placeOf)
      const known = {
        ...said,
        name: document.filename,
        kind: kindOfStored(document),
      }
      if (licensed.has(documentId)) return { ...known, url: origin + quoteHref(document, {}), ...(await ofLicensedCopy(document, page, quote)) }
      const place = await placeOf(document, { page, quote })
      const found = place.verdict === 'verbatim' ? { quote, page: place.page } : {}
      return { ...known, url: origin + quoteHref(document, found), storedDocumentId: documentId, ...place }
    }),
  )
  return { state: 'completed', author: 'assistant', question: asked.question ?? null, answer: { text: asked.answer ?? null, sources } }
}
