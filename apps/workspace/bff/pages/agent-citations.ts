import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { draftWriter } from '@/lib/documents/draft-writer'
import { getAccessibleDocument } from '@/lib/documents/access'
import { readVersionContent } from '@/lib/documents/version-content'
import { isUuid } from '@/lib/ids'
import { citationKey, citationsIn, withCitations, writtenCitation, type PageCitation } from '@/lib/text/page-citations'
import { passageIdsIn } from '@/lib/text/passage-ids'
import { inPool } from '@/lib/utils/in-pool'
import { changeRefused, type AbsentQuote, type ChangedText, type ChangeRefusal } from './page-change'
import { citedSourceLookup, type CitedSourceLookup } from './cited-source-lookup'
import { isPage } from './page-document'

const CHECKS_AT_ONCE = 4
const MOST_CHECKED = 200

type Verdict = { readonly refusal: ChangeRefusal } | { readonly absent: AbsentQuote } | { readonly page: number } | null

async function verdictOn(lookup: CitedSourceLookup, citation: PageCitation): Promise<Verdict> {
  const { label, document, page, quote } = citation
  if (document === null) return null
  const origin = await lookup.originOf(citation)
  if (origin.at === 'nowhere' && !isUuid(document)) return { refusal: { reason: 'unknown_source', label, document } }
  if (quote === null || (origin.at !== 'stored' && origin.at !== 'base')) return null
  const place = await lookup.placeOf(origin, citation)
  if (place.verdict === 'absent') return { absent: { label, quote } }
  if (place.verdict !== 'verbatim' || place.page === undefined || page === null || place.page === page) return null
  return { page: place.page }
}

const PAGE_IN_A_LABEL = /(\b(?:S\.|pp?\.|Seite|page)\s*)(\d+)(?!\d)/i

const onPage = (citation: PageCitation, page: number): PageCitation => ({
  ...citation,
  page,
  label: citation.label.replace(PAGE_IN_A_LABEL, (whole, before: string, said: string) => (Number(said) === citation.page ? `${before}${page}` : whole)),
})

/** A page number that is wrong is put right; a quote that does not stand there refuses the whole change. */
export async function withCheckedCitations(session: AuthorizedSession, before: string, after: string): Promise<ChangedText> {
  const stoodThere = new Set(passageIdsIn(before))
  const passageId = passageIdsIn(after).find((id) => !stoodThere.has(id))
  if (passageId !== undefined) return { ok: false, refusal: { reason: 'passage_id', written: passageId } }

  const known = new Set(citationsIn(before).map(citationKey))
  const cited = citationsIn(after).filter((citation) => !known.has(citationKey(citation)))
  if (cited.length === 0) return { ok: true, text: after }
  const lookup = citedSourceLookup(session, cited)
  const verdicts = await inPool(cited.slice(0, MOST_CHECKED), CHECKS_AT_ONCE, async (citation) => ({ key: citationKey(citation), verdict: await verdictOn(lookup, citation) }))

  const pages = new Map<string, number>()
  const absent: AbsentQuote[] = []
  for (const { key, verdict } of verdicts) {
    if (verdict === null) continue
    if ('refusal' in verdict) return { ok: false, refusal: verdict.refusal }
    if ('absent' in verdict) absent.push(verdict.absent)
    else pages.set(key, verdict.page)
  }
  if (absent.length > 0) return { ok: false, refusal: { reason: 'quote_absent', absent } }

  const text = withCitations(after, (citation, whole) => {
    const page = pages.get(citationKey(citation))
    return page === undefined ? whole : writtenCitation(onPage(citation, page))
  })
  return { ok: true, text }
}

export async function draftTextFromAgent(session: AuthorizedSession, documentId: string, versionId: string, content: string): Promise<string> {
  if ((await draftWriter()).by === 'person') return content
  if (!isPage(await getAccessibleDocument(session, documentId, 'read'))) return content
  const checked = await withCheckedCitations(session, await readVersionContent(session, documentId, versionId), content)
  if (!checked.ok) throw changeRefused(checked.refusal)
  return checked.text
}
