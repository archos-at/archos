import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { documentTitle } from '@/lib/documents/display-name'
import { draftWriter } from '@/lib/documents/draft-writer'
import { kindOfStored, type QuotePlace } from '@/lib/passage-check/find-place'
import { BASE_CORPUS_COLLECTION } from '@/lib/retrieval-scope/collection-scope'
import { describeResource } from '@/lib/sharing/registry'
import { asShelf } from '@/lib/source-kinds'
import { citationKey, citationsIn, type PageCitation } from '@/lib/text/page-citations'
import { inPool } from '@/lib/utils/in-pool'
import { citedSourceLookup, type CitedOrigin, type CitedSourceLookup } from './cited-source-lookup'
import type { CitedSource, CitedSources } from './cited-sources-wire'
import { maskedForAgent } from './screening'
import { requirePage } from './service'
import { readWorkingCopy, storedText } from './working-copy'

const CHECKS_AT_ONCE = 4
const MOST_CHECKED = 200
const HIGHLIGHT_CHARACTERS = 200

const A_FILE_OF_THE_CORPUS = /\.pdf$/i

type Told = Pick<CitedSource, 'title' | 'kind' | 'href' | 'publicUrl'> & Partial<Pick<CitedSource, 'documentId' | 'fileName' | 'collection' | 'shelf' | 'projectId'>>

const highlighted = (quote: string | null): string | undefined => {
  if (quote === null || quote.length <= HIGHLIGHT_CHARACTERS) return quote ?? undefined
  return quote.slice(0, HIGHLIGHT_CHARACTERS).replace(/\s+\S*$/, '')
}

async function toldOf(lookup: CitedSourceLookup, origin: CitedOrigin, citation: PageCitation, page: number | null): Promise<Told> {
  switch (origin.at) {
    case 'stored': {
      const { document } = origin
      const { id: documentId, projectId, collectionName } = document
      const link = describeResource('document').deepLink(documentId, { projectId, collectionName, passage: highlighted(citation.quote) })
      return {
        title: documentTitle(document),
        kind: kindOfStored(document),
        documentId,
        fileName: document.filename,
        collection: collectionName,
        shelf: asShelf(document.scope) ?? null,
        projectId,
        href: page === null ? link : `${link}&page=${page}`,
        publicUrl: null,
      }
    }
    case 'base': {
      const { fileName, displayTitle } = origin.file
      const file = `/api/knowledge-base/documents/${encodeURIComponent(fileName)}`
      return {
        title: displayTitle ?? fileName,
        kind: 'building_law',
        fileName,
        collection: BASE_CORPUS_COLLECTION,
        shelf: 'base',
        href: page === null ? file : `${file}#page=${page}`,
        publicUrl: await lookup.publicAddressOf(fileName),
      }
    }
    case 'address':
      return { title: citation.label, kind: (await lookup.isLaw(origin.url)) ? 'building_law' : 'web', href: null, publicUrl: origin.url }
    default:
      return { title: citation.label, kind: A_FILE_OF_THE_CORPUS.test(citation.document ?? '') ? 'building_law' : 'project', href: null, publicUrl: null }
  }
}

const standingOf = (origin: CitedOrigin, { quote }: PageCitation, { verdict }: QuotePlace): CitedSource['standing'] => {
  if (origin.at === 'nowhere') return 'no-document'
  return quote === null ? 'unquoted' : verdict
}

async function citedSource(lookup: CitedSourceLookup, citation: PageCitation, isChecked: boolean): Promise<CitedSource> {
  const origin = await lookup.originOf(citation)
  const place: QuotePlace = isChecked ? await lookup.placeOf(origin, citation) : { verdict: 'unread' }
  const page = place.verdict === 'verbatim' ? (place.page ?? null) : citation.page
  return {
    documentId: null,
    fileName: null,
    collection: null,
    shelf: null,
    projectId: null,
    ...(await toldOf(lookup, origin, citation, page)),
    key: citationKey(citation),
    page,
    clause: citation.clause,
    quote: citation.quote,
    standing: standingOf(origin, citation, place),
    ...(place.regions && { regions: place.regions }),
  }
}

export interface NamedSource {
  readonly title: string
  readonly publicUrl: string | null
}

/** What each citation is a citation of, by its key, without comparing any quote. */
export async function sourcesNamed(session: AuthorizedSession, citations: readonly PageCitation[]): Promise<Map<string, NamedSource>> {
  const lookup = citedSourceLookup(session, citations)
  const named = await inPool(citations, CHECKS_AT_ONCE, async (citation) => {
    const { title, publicUrl } = await toldOf(lookup, await lookup.originOf(citation), citation, citation.page)
    return [citationKey(citation), { title, publicUrl }] as const
  })
  return new Map(named)
}

/** The sources a page cites, as the one who reads it may see them, and whether the words quoted from each still stand there. */
export async function readCitedSources(session: AuthorizedSession, documentId: string): Promise<CitedSources> {
  const document = await requirePage(session, documentId)
  const forAgent = (await draftWriter()).by !== 'person'
  if (forAgent) await refuseLicensedFileForAgent(session, documentId)
  const { text, contentHash } = await readWorkingCopy(document, async ({ fileId, contentHash }) => ({ text: await storedText(session.organizationId, fileId), contentHash }))
  const citations = citationsIn(forAgent ? await maskedForAgent(session.organizationId, text) : text)
  const lookup = citedSourceLookup(session, citations)
  const indexed = citations.map((citation, at) => ({ citation, at }))
  return { contentHash, sources: await inPool(indexed, CHECKS_AT_ONCE, ({ citation, at }) => citedSource(lookup, citation, at < MOST_CHECKED)) }
}
