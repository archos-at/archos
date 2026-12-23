import 'server-only'
import { isAuthzRefusal, NotFoundError } from '@/lib/api/errors'
import { configuredAppOrigin } from '@/lib/app-origin'
import type { AuthorizedSession } from '@/lib/auth/types'
import { licensedCopiesForAgent } from '@/lib/base-knowledge/door-guard'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { files } from '@/lib/files/client'
import { describeResource } from '@/lib/sharing/registry'
import { piecesOf, regionsOfQuote, standsIn } from './find-quote'
import type { CheckedQuote, PassageCheckRequest, PassageCheckResult } from './wire'

type AskedQuote = PassageCheckRequest['quotes'][number]
type Place = Pick<CheckedQuote, 'verdict' | 'page' | 'regions'>

const PAGES_AT_ONCE = 100
const MOST_PAGES = 1_000

async function documentOrNone(session: AuthorizedSession, id: string): Promise<Document | null> {
  try {
    return await getAccessibleDocument(session, id, 'read')
  } catch (error) {
    if (error instanceof NotFoundError || isAuthzRefusal(error)) return null
    throw error
  }
}

async function onPage(organizationId: string, fileId: string, page: number, quote: string): Promise<Place> {
  const [text, words] = await Promise.all([files.page(organizationId, fileId, page), files.pageWords(organizationId, fileId, page).catch(() => null)])
  const regions = words && regionsOfQuote(words, quote)
  if (regions) return { verdict: 'verbatim', page, regions }
  if (!text) return { verdict: 'unread', page }
  return { verdict: standsIn(text.text, quote) ? 'verbatim' : 'absent', page }
}

async function pageHolding(organizationId: string, fileId: string, quote: string): Promise<number | 'absent' | 'unread'> {
  let read = 0
  for (let from = 1; from <= MOST_PAGES; from += PAGES_AT_ONCE) {
    const pages = await files.pages(organizationId, fileId, { from, limit: PAGES_AT_ONCE })
    read += pages.filter((page) => page.text.trim() !== '').length
    const holding = pages.find((page) => standsIn(page.text, quote))
    if (holding) return holding.number
    if (pages.length < PAGES_AT_ONCE) break
  }
  return read === 0 ? 'unread' : 'absent'
}

async function placeOf(document: Document, { page, quote }: AskedQuote): Promise<Place> {
  if (document.fileId === null || piecesOf(quote).length === 0) return { verdict: 'unread', page }
  if (page !== undefined) {
    const place = await onPage(document.organizationId, document.fileId, page, quote)
    if (place.verdict === 'verbatim') return place
  }
  const holding = await pageHolding(document.organizationId, document.fileId, quote)
  return typeof holding === 'number' ? onPage(document.organizationId, document.fileId, holding, quote) : { verdict: holding, page }
}

/** Whether each quote stands in the document it names, on which page and where on it. Compares characters; judges nothing. */
export async function checkPassages(session: AuthorizedSession, asked: PassageCheckRequest): Promise<PassageCheckResult> {
  const origin = configuredAppOrigin() ?? ''
  const licensed = await licensedCopiesForAgent(session, asked.quotes.map(({ documentId }) => documentId))
  const sources = await Promise.all(
    asked.quotes.map(async (one, index): Promise<CheckedQuote> => {
      const { documentId, quote, page } = one
      const said = { numbers: [one.number ?? index + 1], documentId, quote }
      const document = await documentOrNone(session, documentId)
      if (!document) return { ...said, name: documentId, verdict: 'no-document' }
      const known = {
        ...said,
        name: document.filename,
        kind: document.scope === 'office_shelf' ? ('office' as const) : ('project' as const),
        url: `${origin}${describeResource('document').deepLink(documentId, { projectId: document.projectId, collectionName: document.collectionName })}`,
      }
      if (licensed.has(documentId)) return { ...known, page, verdict: 'unread' }
      return { ...known, storedDocumentId: documentId, ...(await placeOf(document, one)) }
    }),
  )
  return { state: 'completed', author: 'assistant', question: asked.question ?? null, answer: { text: asked.answer ?? null, sources } }
}
