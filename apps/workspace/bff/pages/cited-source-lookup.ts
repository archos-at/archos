import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { editionAddresses } from '@/lib/base-knowledge/context/edition-addresses'
import { licensedCopiesForAgent } from '@/lib/base-knowledge/door-guard'
import { getCached } from '@/lib/cache'
import type { Document } from '@/lib/db/schema/documents'
import { isUuid } from '@/lib/ids'
import { CORPUS_ORGANIZATION, corpusDocumentId, corpusFileId } from '@/lib/knowledge/corpus-files'
import { releasedCorpusFiles, type ReleasedFile } from '@/lib/knowledge/released-corpus'
import { standsIn } from '@/lib/passage-check/find-quote'
import { placeFinder, type PlaceAsked, type QuotePlace } from '@/lib/passage-check/find-place'
import { documentOrNone } from '@/lib/passage-check/service'
import { isLawTextUrl } from '@/lib/law-text/hosts'
import { fetchLawText } from '@/lib/law-text/read'
import type { PageCitation } from '@/lib/text/page-citations'
import { answered } from '@/lib/documents/file-answers'
import { pageForReader } from '@/lib/documents/text-file-name'
import { isPage } from './page-document'
import { readWorkingCopy } from './working-copy'

/** `nowhere`: the reader has no such source. `unknown`: which files the base knowledge holds could not be read. */
export type CitedOrigin =
  | { readonly at: 'stored'; readonly document: Document }
  | { readonly at: 'base'; readonly file: ReleasedFile }
  | { readonly at: 'address'; readonly url: string }
  | { readonly at: 'nowhere' }
  | { readonly at: 'unknown' }

export interface CitedSourceLookup {
  originOf(citation: PageCitation): Promise<CitedOrigin>
  /** Where the quoted words stand in the source, as far as its text may be read. */
  placeOf(origin: CitedOrigin, citation: PageCitation): Promise<QuotePlace>
  publicAddressOf(fileName: string): Promise<string | null>
  isLaw(url: string): Promise<boolean>
}

const LAW_KEPT_MS = 24 * 60 * 60 * 1000
const PATIENCE_MS = 6_000

const UNREAD: QuotePlace = { verdict: 'unread' }

const withinPatience = <T>(asked: Promise<T>, otherwise: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const patience = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(otherwise), PATIENCE_MS)
  })
  return Promise.race([asked, patience]).finally(() => clearTimeout(timer))
}

async function standsInLaw(organizationId: string, url: string, quote: string): Promise<QuotePlace> {
  const read = getCached(`law-quote:${organizationId}:${JSON.stringify([url, quote])}`, LAW_KEPT_MS, async (): Promise<QuotePlace> => {
    const { text, truncated } = await fetchLawText(url, undefined, quote)
    if (standsIn(text, quote)) return { verdict: 'verbatim' }
    return truncated ? UNREAD : { verdict: 'absent' }
  })
  return withinPatience(read.catch(() => UNREAD), UNREAD)
}

/** What the sources a page cites are to the one who reads it, with that person's rights; each document and file is asked for once. */
export function citedSourceLookup(session: AuthorizedSession, citations: readonly PageCitation[]): CitedSourceLookup {
  const { organizationId } = session
  const placed = placeFinder()
  const documents = new Map<string, Promise<Document | null>>()
  let corpus: Promise<ReadonlyMap<string, ReleasedFile> | null> | undefined
  let licensed: Promise<ReadonlySet<string>> | undefined
  let addresses: ReturnType<typeof editionAddresses> | undefined

  const documentOf = (id: string): Promise<Document | null> => {
    const asked = documents.get(id) ?? documentOrNone(session, id)
    documents.set(id, asked)
    return asked
  }

  const corpusFiles = (): Promise<ReadonlyMap<string, ReleasedFile> | null> =>
    (corpus ??= withinPatience(
      releasedCorpusFiles(organizationId).then(
        (files) => new Map(files.flatMap((file) => [corpusDocumentId(file.fileName), file.fileName.toLowerCase()].map((name) => [name, file] as const))),
        () => null,
      ),
      null,
    ))

  async function editionsCited(): Promise<Awaited<ReturnType<typeof editionAddresses>>> {
    const known = citations.some(({ document }) => document !== null) ? await corpusFiles() : null
    const files = citations.flatMap(({ document }) => known?.get(document?.toLowerCase() ?? '')?.fileName ?? [])
    return editionAddresses(organizationId, { files: [...new Set(files)], urls: [...new Set(citations.flatMap(({ url }) => url ?? []))] })
  }

  const licensedCopies = (): Promise<ReadonlySet<string>> =>
    (licensed ??= licensedCopiesForAgent(session, citations.flatMap(({ document }) => (document && isUuid(document) ? [document.toLowerCase()] : []))))

  async function placeInFile(origin: CitedOrigin, asked: PlaceAsked): Promise<QuotePlace> {
    if (origin.at === 'base') {
      const { fileName, currentSha256 } = origin.file
      return currentSha256 === null ? UNREAD : placed({ organizationId: CORPUS_ORGANIZATION, fileId: corpusFileId(fileName, currentSha256) }, asked)
    }
    if (origin.at !== 'stored' || (await licensedCopies()).has(origin.document.id)) return UNREAD
    const { document } = origin
    const placedIn = (fileId: string | null): Promise<QuotePlace> => answered(placed({ organizationId: document.organizationId, fileId }, asked))
    return isPage(document) ? readWorkingCopy(document, ({ fileId }) => placedIn(fileId)) : placedIn(document.fileId)
  }

  return {
    async originOf({ document: name, url }) {
      if (name === null) return url === null ? { at: 'nowhere' } : { at: 'address', url }
      const wanted = name.toLowerCase()
      const document = isUuid(wanted) ? await documentOf(wanted) : null
      if (document) return { at: 'stored', document }
      const files = await corpusFiles()
      if (files === null) return { at: 'unknown' }
      const file = files.get(wanted)
      return file ? { at: 'base', file } : { at: 'nowhere' }
    },

    async placeOf(origin, { quote, page }) {
      if (quote === null) return UNREAD
      if (origin.at === 'address') return isLawTextUrl(origin.url) ? standsInLaw(organizationId, origin.url, quote) : UNREAD
      const shownPage = (number: number | null | undefined): number | undefined => (origin.at === 'stored' ? pageForReader(origin.document.filename, number) : (number ?? undefined))
      const place = await placeInFile(origin, { quote, page: shownPage(page) }).catch(() => UNREAD)
      return { ...place, page: shownPage(place.page) }
    },

    async publicAddressOf(fileName) {
      return (await (addresses ??= editionsCited())).find(({ corpusFile }) => corpusFile === fileName)?.url ?? null
    },

    async isLaw(url) {
      return isLawTextUrl(url) || (await (addresses ??= editionsCited())).some((edition) => edition.url === url)
    },
  }
}
