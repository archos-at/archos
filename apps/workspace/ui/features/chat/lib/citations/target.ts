import type { RevisionRef } from '@/lib/documents/revision-links'
import type { Shelf } from '@/lib/source-kinds'
import { citedLoci, type CitationLocus, type CitedDocument } from './model'
import { isHttpUrl } from './text'
import { parseKbLocator, type KbCitationLocator } from './locator'
import { surfaceOf } from '@/lib/documents/file-surface'
import {
  isIndexedFromRendition,
  isInlinePreviewable,
  isRenditionSource,
} from '@/lib/documents/preview-types'

export interface StoredDocumentRef {
  id: string
  filename: string
  contentType?: string | null
  shelf?: Shelf
  supersededBy?: RevisionRef | null
}

const STORED_SHELVES: ReadonlySet<Shelf> = new Set<Shelf>(['project', 'office_shelf', 'session'])

export type CitationTarget =
  | { kind: 'url'; url: string }
  | {
      kind: 'ris'
      title: string
      url: string
      snippet?: string
    }
  | {
      kind: 'document'
      title: string
      fileName: string
      page?: number
      snippet?: string
      document:
        | {
            type: 'stored'
            id: string
            filename: string
            contentType: string | null
            shelf?: Shelf
          }
        | { type: 'base'; fileName: string }
      supersededBy?: RevisionRef
    }
  | {
      kind: 'download'
      title: string
      fileName: string
      snippet?: string
      document: { type: 'stored'; id: string; filename: string; contentType: string | null }
      supersededBy?: RevisionRef
    }
  | { kind: 'info'; title: string; snippet?: string }

const renditionPage = (filename: string, locus: CitationLocus | undefined): number => {
  const page = locus?.page
  if (
    isIndexedFromRendition(filename) &&
    typeof page === 'number' &&
    Number.isInteger(page) &&
    page >= 1
  )
    return page
  return 1
}

const pageIn = (stored: StoredDocumentRef, locus: CitationLocus | undefined): number | undefined => {
  if (surfaceOf(stored).kind === 'text') return undefined
  return isRenditionSource(stored) ? renditionPage(stored.filename, locus) : locus?.page
}

const opensInView = (stored: StoredDocumentRef): boolean =>
  isInlinePreviewable(stored.contentType) || isRenditionSource(stored) || surfaceOf(stored).kind === 'text'

const supersededByOf = (row: StoredDocumentRef): { supersededBy?: RevisionRef } =>
  row.supersededBy ? { supersededBy: row.supersededBy } : {}

const documentLocator = (doc: CitedDocument): KbCitationLocator | null => {
  if (doc.fileName?.trim()) return { filename: doc.fileName.trim(), shelf: doc.shelf }
  for (const locus of doc.loci) {
    const parsed = locus.citationKey ? parseKbLocator(locus.citationKey) : null
    if (parsed) return { ...parsed, shelf: doc.shelf ?? parsed.shelf }
  }
  return null
}

export const citedFileName = (doc: CitedDocument): string | null => documentLocator(doc)?.filename ?? null

export const RIS_DOCUMENT_HOSTS: ReadonlySet<string> = new Set([
  'www.ris.bka.gv.at',
  'ris.bka.gv.at',
  'data.bka.gv.at',
])

export const isRisUrl = (url: string | undefined | null): boolean => {
  if (!url) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && RIS_DOCUMENT_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

const isActionable = (locus: CitationLocus | undefined): locus is CitationLocus =>
  locus != null &&
  ((typeof locus.page === 'number' && Number.isFinite(locus.page)) || !!locus.snippet?.trim())

const openAt = (doc: CitedDocument, locus?: CitationLocus): CitationLocus | undefined => {
  const asked = locus ?? citedLoci(doc)[0] ?? doc.loci[0]
  if (isActionable(asked)) return asked
  return citedLoci(doc).find(isActionable) ?? doc.loci.find(isActionable) ?? asked
}

export const openAtLocus = (doc: CitedDocument, locus?: CitationLocus): CitationLocus | undefined =>
  openAt(doc, locus)

const storedByName = (
  rows: readonly StoredDocumentRef[],
  wanted: string,
  shelf: Shelf | undefined,
  isStoredShelf: boolean
): StoredDocumentRef | undefined => {
  const named = rows.filter((row) => row.filename.toLowerCase() === wanted)
  const inScope =
    shelf === undefined ? named : isStoredShelf ? named.filter((row) => row.shelf === undefined || row.shelf === shelf) : []
  const first = inScope[0]
  const namesakes = new Set(inScope.filter((row) => row.shelf === first?.shelf).map((row) => row.id))
  return namesakes.size === 1 ? first : undefined
}

const addressTarget = (doc: CitedDocument, url: string, snippet: string | undefined): CitationTarget =>
  isRisUrl(url) ? { kind: 'ris', title: doc.title, url, snippet } : { kind: 'url', url }

export const resolveCitationTarget = (
  doc: CitedDocument,
  options?: {
    locus?: CitationLocus
    storedDocuments?: StoredDocumentRef[]
    baseCorpusFiles?: string[]
  }
): CitationTarget => {
  const locus = openAt(doc, options?.locus)
  const snippet = options?.locus?.snippet ?? locus?.snippet ?? doc.snippet
  if (isHttpUrl(doc.url)) return addressTarget(doc, doc.url!, snippet)

  const locator = documentLocator(doc)
  const storedId = doc.storedDocumentId

  if (locator || storedId) {
    const wanted = locator?.filename.toLowerCase()
    const shelf = locator?.shelf ?? doc.shelf
    const isStoredShelf = shelf !== undefined && STORED_SHELVES.has(shelf)
    const baseFile = storedId ? undefined : options?.baseCorpusFiles?.find((name) => name.toLowerCase() === wanted)
    const storedDoc = storedId
      ? options?.storedDocuments?.find((row) => row.id === storedId)
      : storedByName(options?.storedDocuments ?? [], wanted ?? '', shelf, isStoredShelf)

    if (storedDoc && opensInView(storedDoc)) {
      return {
        kind: 'document',
        title: doc.title,
        fileName: storedDoc.filename,
        page: pageIn(storedDoc, locus),
        snippet,
        document: {
          type: 'stored',
          id: storedDoc.id,
          filename: storedDoc.filename,
          contentType: storedDoc.contentType ?? null,
          ...(storedDoc.shelf ? { shelf: storedDoc.shelf } : {}),
        },
        ...supersededByOf(storedDoc),
      }
    }
    if (baseFile && !isStoredShelf) {
      return {
        kind: 'document',
        title: doc.title,
        fileName: baseFile,
        page: locus?.page,
        snippet,
        document: { type: 'base', fileName: baseFile },
      }
    }
    if (storedDoc) {
      return {
        kind: 'download',
        title: doc.title,
        fileName: storedDoc.filename,
        snippet,
        document: {
          type: 'stored',
          id: storedDoc.id,
          filename: storedDoc.filename,
          contentType: storedDoc.contentType ?? null,
        },
        ...supersededByOf(storedDoc),
      }
    }
  }

  const publicUrl = doc.line?.public_url
  if (publicUrl && isHttpUrl(publicUrl)) return addressTarget(doc, publicUrl, snippet)

  return { kind: 'info', title: doc.title, snippet }
}

export const citedAndOpenedPage = (
  citation: { locus?: Pick<CitationLocus, 'page'> },
  target: CitationTarget
): { cited_page: number | null; opened_page: number | null; has_passage: boolean } => ({
  cited_page: citation.locus?.page ?? null,
  opened_page: target.kind === 'document' ? (target.page ?? null) : null,
  has_passage: target.kind === 'document' && Boolean(target.snippet?.trim()),
})
