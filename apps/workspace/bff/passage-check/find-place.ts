import 'server-only'
import type { Document } from '@/lib/db/schema/documents'
import { files } from '@/lib/files/client'
import type { SourceKind } from '@/lib/source-kinds'
import type { PageRegion } from '@/shared/page-region'
import { piecesOf, regionsOfQuote, standsIn } from './find-quote'

export interface StoredFile {
  readonly organizationId: string
  readonly fileId: string | null
}

export interface QuotePlace {
  verdict: 'verbatim' | 'absent' | 'unread'
  page?: number
  regions?: PageRegion[]
}

export interface PlaceAsked {
  readonly quote: string
  readonly page?: number
}

const PAGES_AT_ONCE = 100
const MOST_PAGES = 1_000

export const kindOfStored = ({ scope }: Pick<Document, 'scope'>): SourceKind => (scope === 'office_shelf' ? 'office' : 'project')

/** Finds quotes in stored files, reading each page once however many quotes are looked for. */
export function placeFinder(): (file: StoredFile, asked: PlaceAsked) => Promise<QuotePlace> {
  const read = new Map<string, Promise<unknown>>()
  const once = <T>(key: string, ask: () => Promise<T>): Promise<T> => {
    const known = read.get(key) as Promise<T> | undefined
    if (known) return known
    const asked = ask()
    read.set(key, asked)
    return asked
  }

  async function onPage(organizationId: string, fileId: string, page: number, quote: string): Promise<QuotePlace> {
    const [text, words] = await Promise.all([
      once(`text ${fileId} ${page}`, () => files.page(organizationId, fileId, page)),
      once(`words ${fileId} ${page}`, () => files.pageWords(organizationId, fileId, page).catch(() => null)),
    ])
    const regions = words && regionsOfQuote(words, quote)
    if (regions) return { verdict: 'verbatim', page, regions }
    if (!text) return { verdict: 'unread', page }
    return { verdict: standsIn(text.text, quote) ? 'verbatim' : 'absent', page }
  }

  async function pageHolding(organizationId: string, fileId: string, quote: string): Promise<number | 'absent' | 'unread'> {
    let withText = 0
    for (let from = 1; from <= MOST_PAGES; from += PAGES_AT_ONCE) {
      const pages = await once(`pages ${fileId} ${from}`, () => files.pages(organizationId, fileId, { from, limit: PAGES_AT_ONCE }))
      withText += pages.filter((page) => page.text.trim() !== '').length
      const holding = pages.find((page) => standsIn(page.text, quote))
      if (holding) return holding.number
      if (pages.length < PAGES_AT_ONCE) break
    }
    return withText === 0 ? 'unread' : 'absent'
  }

  return async ({ organizationId, fileId }, { page, quote }) => {
    if (fileId === null || piecesOf(quote).length === 0) return { verdict: 'unread', page }
    if (page !== undefined) {
      const place = await onPage(organizationId, fileId, page, quote)
      if (place.verdict === 'verbatim') return place
    }
    const holding = await pageHolding(organizationId, fileId, quote)
    return typeof holding === 'number' ? onPage(organizationId, fileId, holding, quote) : { verdict: holding, page }
  }
}
