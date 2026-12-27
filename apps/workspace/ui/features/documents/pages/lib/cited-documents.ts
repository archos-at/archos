import { CitationAccumulator, citationNumbers, type CitationRef, type CitedDocument } from '@/features/chat/cited-documents'
import { pageForReader } from '@/lib/documents/text-file-name'
import { isUuid } from '@/lib/ids'
import type { CitedSource } from '@/lib/pages/cited-sources-wire'
import { asShelf } from '@/lib/source-kinds'
import type { NumberedCitation } from './citation-numbers'

export interface PageSource extends NumberedCitation {
  /** The place the citation names, as the chat's parts read it. */
  readonly ref: CitationRef
  /** What the server found behind the citation; null until it answered. */
  readonly found: CitedSource | null
  /** False while a document is known by its id alone, so its kind and its colour are not. */
  readonly isKnown: boolean
}

export interface PageSources {
  readonly byKey: ReadonlyMap<string, PageSource>
  readonly documents: readonly CitedDocument[]
}

export const NO_SOURCES: PageSources = { byKey: new Map(), documents: [] }

export const isInDoubt = ({ found }: Pick<PageSource, 'found'>): boolean => found?.standing === 'absent' || found?.standing === 'no-document'

export function sourcesOfPage(cited: readonly NumberedCitation[], answered: ReadonlyMap<string, CitedSource>): PageSources {
  if (cited.length === 0) return NO_SOURCES
  const documents = new CitationAccumulator()
  const byKey = new Map<string, PageSource>()
  for (const { number, key, citation } of cited) {
    const found = answered.get(key) ?? null
    const isKnown = found !== null || citation.url !== null || !isUuid(citation.document ?? '')
    const fileName = found?.fileName ?? (isKnown ? citation.document : null)
    const page = pageForReader(fileName, found?.page ?? citation.page)
    const place = { page, clause: citation.clause ?? undefined, snippet: citation.quote ?? undefined, regions: found?.regions, number, isCited: true }
    const document = documents.add({
      identity: { documentId: found?.documentId ?? citation.document ?? citation.url ?? citation.label },
      title: found?.title ?? citation.label,
      fileName,
      storedDocumentId: found?.documentId,
      collection: found?.collection,
      shelf: asShelf(found?.shelf),
      url: found?.publicUrl ?? citation.url,
      kind: found?.kind,
      locus: place,
    })
    if (document) byKey.set(key, { number, key, citation, found, isKnown, ref: { document, locus: { ...place, key } } })
  }
  return { byKey, documents: documents.build() }
}

export const sourcesOfDocument = ({ byKey }: PageSources, document: CitedDocument): PageSource[] => {
  const numbers = new Set(citationNumbers(document))
  return [...byKey.values()].filter(({ number }) => numbers.has(number))
}
