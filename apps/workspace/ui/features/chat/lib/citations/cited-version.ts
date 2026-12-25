import { servesVersionInline } from '@/lib/documents/inline-version-types'
import type { DocumentVersionListResponse, DocumentVersionView } from '@/lib/documents/lifecycle-types'
import { locusVersionKey, type CitationLocus, type CitationRef, type LocusVersion } from './model'

export type CitedVersion = { documentId: string } & LocusVersion

export interface CitedVersionStanding {
  openVersionId: string | null
  newerThanCited: boolean
  draftCited: boolean
  citedNumber: number | null
  currentNumber: number | null
  /** The versions could not be read, so whether this one is current is not known. */
  unchecked?: true
}

export const CITED_AS_TODAY: CitedVersionStanding = {
  openVersionId: null,
  newerThanCited: false,
  draftCited: false,
  citedNumber: null,
  currentNumber: null,
}

export const CITED_UNCHECKED: CitedVersionStanding = { ...CITED_AS_TODAY, unchecked: true }

const BYTES_STATES: ReadonlySet<string> = new Set(['published', 'superseded'])

export const citedVersionOf = (
  citation: CitationRef,
  locus: CitationLocus | undefined = citation.locus
): CitedVersion | null => {
  const version = locus?.version
  const documentId = citation.document.storedDocumentId
  if (!version || !documentId) return null
  return { documentId, ...version }
}

export const citedVersionKey = (cited: CitedVersion): string => locusVersionKey(cited) ?? ''

type Listing = Pick<DocumentVersionListResponse, 'publishedVersionId' | 'versions'>

interface Quoted {
  id: string
  number: number
  view: DocumentVersionView | undefined
}

const quotedVersion = (cited: CitedVersion, { publishedVersionId, versions }: Listing): Quoted | null => {
  if ('id' in cited) {
    return { id: cited.id, number: cited.number, view: versions.find((version) => version.id === cited.id) }
  }
  const same = versions.filter((version) => version.contentHash === cited.contentHash)
  const view = same.find((version) => version.id === publishedVersionId) ?? same[0]
  return view ? { id: view.id, number: view.versionNumber, view } : null
}

export const citedVersionStanding = (
  cited: CitedVersion,
  listing: Listing,
  documentContentType?: string | null
): CitedVersionStanding => {
  const quoted = quotedVersion(cited, listing)
  if (!quoted) return CITED_AS_TODAY
  const draftCited = quoted.view !== undefined && !BYTES_STATES.has(quoted.view.state)
  if (!listing.publishedVersionId || quoted.id === listing.publishedVersionId) {
    return draftCited ? { ...CITED_AS_TODAY, draftCited, citedNumber: quoted.number } : CITED_AS_TODAY
  }
  const current = listing.versions.find((version) => version.id === listing.publishedVersionId)
  const quotedOpens =
    quoted.view !== undefined &&
    !draftCited &&
    quoted.view.bytesReadable !== false &&
    servesVersionInline(quoted.view.contentType ?? documentContentType)
  const newerThanCited =
    !draftCited && current !== undefined && current.versionNumber > quoted.number && current.bytesReadable !== false
  return {
    openVersionId: quotedOpens ? quoted.id : null,
    newerThanCited,
    draftCited,
    citedNumber: quoted.number,
    currentNumber: newerThanCited && current ? current.versionNumber : null,
  }
}
