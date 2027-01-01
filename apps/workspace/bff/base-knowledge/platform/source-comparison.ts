import 'server-only'
import { ApiError } from '@/lib/api/errors'
import type { CitedPassage } from '@/lib/db/schema/knowledge-records'
import type { Tx } from '../store/repository'
import { CaptureFetchError, type ConfiguredSource, type FetchedPage, fetchSourcePage } from './capture-fetch'
import { type ComparableCapture, comparableCapturesOf } from './captures'
import { type Comparison, comparisonsOf, insertComparisons, revisionsUncompared, sourcesStanding } from './comparison-store'
import { configuredSource } from './onboarding'
import { passageAround } from './passages'
import { MIN_STATEMENT_WORDS, quoteFound, quotesCarryAStatement } from './quote'
import { builtInSources } from './source-checks'
import { activeSources } from './sources'
import { newestPerRecord, platformTransaction, type RequestRevision, requestRevisions } from './store'
import { attachedTexts } from './text-store'
import type { AttachedTextView } from './text-wire'

export const SOURCE_NOT_CONFIRMED = 'SOURCE_NOT_CONFIRMED'

export const MAX_PAGES_FETCHED_PER_CALL = 20

const FETCHES_AT_ONCE = 4

export interface Unconfirmed {
  recordId: string
  url: string | null
  detail: string
}

interface Compared {
  comparisons: Comparison[]
  unconfirmed: Unconfirmed[]
}

interface Proposed {
  revision: RequestRevision
  captures: ReadonlyMap<string, ComparableCapture>
  text: AttachedTextView | null
}

interface OfficialPage {
  sourceId: string
  sourceRevisionId: string | null
  url: string
  sha256: string
  text: string | null
  fetchedAt: string
}

type Reached = OfficialPage | { failure: string }

export function refuseUnconfirmed(unconfirmed: readonly Unconfirmed[]): never {
  const named = [...new Set(unconfirmed.map((one) => one.recordId))]
  throw new ApiError(
    409,
    SOURCE_NOT_CONFIRMED,
    `${named.length} record(s) could not be confirmed against an official source (${named.slice(0, 5).join(', ')}), so nothing was recorded.`,
    {
      problems: unconfirmed.slice(0, 50),
      hint:
        'For a page or text the platform did not fetch, record `sourceChecked` with platform-knowledge-change-request-review first: the platform fetches it again and compares. ' +
        'What it cannot confirm is not approved on a handed-over confirmation: cite the page of an official source in a new change request, or tell the person, who decides this one under Platform → Countries.',
    },
  )
}

const pageOfCapture = (capture: ComparableCapture): OfficialPage | null =>
  capture.countsAsFetched && capture.sourceId
    ? { sourceId: capture.sourceId, sourceRevisionId: capture.sourceRevisionId, url: capture.finalUrl ?? capture.url, sha256: capture.sha256, text: capture.text, fetchedAt: capture.retrievedAt.toISOString() }
    : null

function pageOfText(text: AttachedTextView): OfficialPage | null {
  if (!text.countsAsFetched || !text.sourceId || !text.url || !text.sha256 || !text.attachedAt) return null
  return { sourceId: text.sourceId, sourceRevisionId: text.sourceRevisionId, url: text.url, sha256: text.sha256, text: null, fetchedAt: text.attachedAt }
}

const comparisonWith = (page: OfficialPage, revisionId: string, captureId: string | null, passages: CitedPassage[]): Comparison => ({
  passages,
  revisionId,
  captureId,
  sourceId: page.sourceId,
  sourceRevisionId: page.sourceRevisionId,
  url: page.url,
  sha256: page.sha256,
  comparedAt: page.fetchedAt,
})

async function proposedIn(tx: Tx, requestId: string): Promise<Proposed[]> {
  const revisions = newestPerRecord(await requestRevisions(tx, requestId))
  const cited = revisions.flatMap((revision) => (revision.provenance.citations ?? []).flatMap((citation) => (citation.captureId ? [citation.captureId] : [])))
  const [captures, texts] = await Promise.all([comparableCapturesOf(tx, requestId, cited), attachedTexts(tx, requestId)])
  return revisions.map((revision) => ({ revision, captures, text: texts.find((text) => text.revisionId === revision.revisionId) ?? null }))
}

function pagesWithoutOfficialFetch({ revision, captures, text }: Proposed): string[] {
  const cited = (revision.provenance.citations ?? []).flatMap((citation) => captures.get(citation.captureId?.toLowerCase() ?? '') ?? [])
  const open = cited.filter((capture) => pageOfCapture(capture) === null).map((capture) => capture.url)
  const textUrl = text && !pageOfText(text) && text.url ? [text.url] : []
  return [...open, ...textUrl]
}

function compareRecord({ revision, captures, text }: Proposed, reached: ReadonlyMap<string, Reached>): Compared {
  const { recordId, revisionId } = revision
  const comparisons = new Map<string, Comparison>()
  const unconfirmed: Unconfirmed[] = []
  const refuse = (url: string | null, detail: string) => unconfirmed.push({ recordId, url, detail })
  const officialPages: OfficialPage[] = []

  if (revision.type === 'source') refuse(null, 'registers a source; which source counts as official is a person’s decision.')
  const citations = revision.provenance.citations ?? []
  if (citations.length === 0) refuse(null, 'cites no page.')
  else if (!quotesCarryAStatement(citations.map((citation) => citation.quote ?? ''))) {
    refuse(citations[0]?.url ?? null, `quotes fewer than ${MIN_STATEMENT_WORDS} words at a time, too little to carry what it says.`)
  }
  for (const citation of citations) {
    const capture = captures.get(citation.captureId?.toLowerCase() ?? '')
    if (!capture || !citation.quote) {
      refuse(citation.url ?? capture?.url ?? null, 'has a citation without a captured page and a quote.')
      continue
    }
    const page = pageOfCapture(capture) ?? reached.get(capture.url) ?? { failure: 'was not fetched from an official source, and nobody compared it with one yet.' }
    if ('failure' in page) {
      refuse(capture.url, page.failure)
      continue
    }
    officialPages.push(page)
    if (page.text === null) {
      refuse(page.url, 'answers no text the quote could be found in.')
      continue
    }
    const around = quoteFound(citation.quote, page.text) ? passageAround(citation.quote, page.text) : null
    if (around === null) refuse(page.url, 'does not hold the quoted words.')
    else comparisons.set(capture.id, comparisonWith(page, revisionId, capture.id, [...(comparisons.get(capture.id)?.passages ?? []), { quote: citation.quote, around }]))
  }

  if (text) {
    const own = pageOfText(text)
    const fetched = text.url ? reached.get(text.url) : undefined
    const candidates = [...(own ? [own] : []), ...(fetched && !('failure' in fetched) ? [fetched] : []), ...officialPages]
    const same = candidates.find((page) => page.sha256 === text.sha256)
    if (same) comparisons.set('text', comparisonWith(same, revisionId, null, []))
    else refuse(text.url, `keeps a text (${text.corpusFile}) whose bytes are at no official address it names.`)
  }
  return { comparisons: [...comparisons.values()], unconfirmed }
}

function compareAll(proposed: readonly Proposed[], reached: ReadonlyMap<string, Reached>): Compared {
  const each = proposed.map((one) => compareRecord(one, reached))
  return { comparisons: each.flatMap((one) => one.comparisons), unconfirmed: each.flatMap((one) => one.unconfirmed) }
}

interface OfficialSource {
  sourceId: string
  sourceRevisionId: string | null
  hosts: readonly string[]
  configured: ConfiguredSource | undefined
}

/** Built into the product, or released and still standing: a draft, or a release whose second review is due, proves nothing. */
async function officialSources(): Promise<OfficialSource[]> {
  const [released, builtIn] = await Promise.all([
    platformTransaction(async (tx) => {
      const sources = await sourcesStanding(tx, await activeSources(tx))
      return Promise.all(sources.map(async (source) => ({ sourceId: source.key, sourceRevisionId: source.revisionId, hosts: source.hosts, configured: await configuredSource(tx, source) })))
    }),
    builtInSources(),
  ])
  return [...released, ...builtIn.map((source) => ({ sourceId: source.sourceKey, sourceRevisionId: null, hosts: source.hosts, configured: undefined }))]
}

function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' ? parsed.hostname.toLowerCase() : null
  } catch {
    return null
  }
}

async function fetchAgain(url: string, sources: readonly OfficialSource[]): Promise<Reached> {
  const host = hostOf(url)
  const source = host ? sources.find((one) => one.hosts.includes(host)) : undefined
  if (!source) return { failure: `${host ?? url} is on no official source this platform knows.` }
  let page: FetchedPage
  try {
    page = await fetchSourcePage(source.sourceId, url, source.configured)
  } catch (error) {
    if (error instanceof CaptureFetchError) return { failure: `could not be fetched again: ${error.message}` }
    throw error
  }
  return { sourceId: source.sourceId, sourceRevisionId: source.sourceRevisionId, url: page.finalUrl, sha256: page.sha256, text: page.text, fetchedAt: page.retrievedAt }
}

async function fetchAllAgain(urls: readonly string[]): Promise<Map<string, Reached>> {
  const reached = new Map<string, Reached>()
  if (urls.length === 0) return reached
  let sources: OfficialSource[]
  try {
    sources = await officialSources()
  } catch (error) {
    if (!(error instanceof CaptureFetchError)) throw error
    const failure = `could not be fetched again: ${error.message}`
    return new Map(urls.map((url) => [url, { failure }]))
  }
  for (let start = 0; start < urls.length; start += FETCHES_AT_ONCE) {
    const batch = urls.slice(start, start + FETCHES_AT_ONCE)
    const pages = await Promise.all(batch.map((url) => fetchAgain(url, sources)))
    batch.forEach((url, index) => reached.set(url, pages[index]!))
  }
  return reached
}

/** What a handed-over source check stands on: the platform fetches each page again and looks for the quote itself. */
export async function compareWithOfficialSources(requestId: string, revisionIds: ReadonlySet<string>): Promise<Comparison[]> {
  const proposed = (await platformTransaction((tx) => proposedIn(tx, requestId))).filter(({ revision }) => revisionIds.has(revision.revisionId))
  const urls = [...new Set(proposed.flatMap(pagesWithoutOfficialFetch))]
  if (urls.length > MAX_PAGES_FETCHED_PER_CALL) {
    throw new ApiError(422, 'TOO_MANY_PAGES', `These records cite ${urls.length} pages to compare; one call compares ${MAX_PAGES_FETCHED_PER_CALL}. Nothing was recorded.`, {
      hint: 'Send the source checks record by record, in several calls.',
    })
  }
  const { comparisons, unconfirmed } = compareAll(proposed, await fetchAllAgain(urls))
  if (unconfirmed.length > 0) refuseUnconfirmed(unconfirmed)
  return comparisons
}

/** Every record of the request compared with an official source, now or by an earlier source check; else nothing is approved. */
export async function requireAllCompared(tx: Tx, requestId: string, by: string): Promise<void> {
  const proposed = await proposedIn(tx, requestId)
  const recorded = await comparisonsOf(tx, requestId)
  const { comparisons, unconfirmed } = compareAll(
    proposed.filter(({ revision }) => !recorded.has(revision.revisionId)),
    new Map(),
  )
  if (unconfirmed.length > 0) refuseUnconfirmed(unconfirmed)
  await insertComparisons(tx, requestId, by, comparisons)
  const withdrawn = await revisionsUncompared(tx, proposed.map(({ revision }) => revision.revisionId))
  refuseWithdrawn(proposed.filter(({ revision }) => withdrawn.has(revision.revisionId)))
}

function refuseWithdrawn(withdrawn: readonly Proposed[]): void {
  if (withdrawn.length === 0) return
  refuseUnconfirmed(withdrawn.map(({ revision }) => ({ recordId: revision.recordId, url: null, detail: 'was compared with a source that no longer counts as official.' })))
}
