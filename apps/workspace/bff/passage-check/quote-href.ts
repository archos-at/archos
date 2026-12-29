import type { Document } from '@/lib/db/schema/documents'
import { describeResource } from '@/lib/sharing/registry'

const MARKED_CHARACTERS = 200

const marked = (quote: string): string => (quote.length <= MARKED_CHARACTERS ? quote : quote.slice(0, MARKED_CHARACTERS).replace(/\s+\S*$/, ''))

/** The address that opens a stored document at the page of a quote, its words marked. */
export function quoteHref(document: Pick<Document, 'id' | 'projectId'> & Partial<Pick<Document, 'collectionName'>>, { quote, page }: { quote?: string | null; page?: number | null }): string {
  const { id, projectId, collectionName } = document
  const link = describeResource('document').deepLink(id, { projectId, collectionName, ...(quote ? { passage: marked(quote) } : {}) })
  return page ? `${link}&page=${page}` : link
}
