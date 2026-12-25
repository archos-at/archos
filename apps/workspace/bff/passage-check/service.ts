import 'server-only'
import { isAuthzRefusal, NotFoundError } from '@/lib/api/errors'
import { configuredAppOrigin } from '@/lib/app-origin'
import type { AuthorizedSession } from '@/lib/auth/types'
import { licensedCopiesForAgent } from '@/lib/base-knowledge/door-guard'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { describeResource } from '@/lib/sharing/registry'
import { kindOfStored, placeFinder } from './find-place'
import type { CheckedQuote, PassageCheckRequest, PassageCheckResult } from './wire'

export async function documentOrNone(session: AuthorizedSession, id: string): Promise<Document | null> {
  try {
    return await getAccessibleDocument(session, id, 'read')
  } catch (error) {
    if (error instanceof NotFoundError || isAuthzRefusal(error)) return null
    throw error
  }
}

/** Whether each quote stands in the document it names, on which page and where on it. Compares characters; judges nothing. */
export async function checkPassages(session: AuthorizedSession, asked: PassageCheckRequest): Promise<PassageCheckResult> {
  const origin = configuredAppOrigin() ?? ''
  const licensed = await licensedCopiesForAgent(session, asked.quotes.map(({ documentId }) => documentId))
  const placeOf = placeFinder()
  const sources = await Promise.all(
    asked.quotes.map(async (one, index): Promise<CheckedQuote> => {
      const { documentId, quote, page } = one
      const said = { numbers: [one.number ?? index + 1], documentId, quote }
      const document = await documentOrNone(session, documentId)
      if (!document) return { ...said, name: documentId, verdict: 'no-document' }
      const known = {
        ...said,
        name: document.filename,
        kind: kindOfStored(document),
        url: `${origin}${describeResource('document').deepLink(documentId, { projectId: document.projectId, collectionName: document.collectionName })}`,
      }
      if (licensed.has(documentId)) return { ...known, page, verdict: 'unread' }
      return { ...known, storedDocumentId: documentId, ...(await placeOf(document, { page, quote })) }
    }),
  )
  return { state: 'completed', author: 'assistant', question: asked.question ?? null, answer: { text: asked.answer ?? null, sources } }
}
