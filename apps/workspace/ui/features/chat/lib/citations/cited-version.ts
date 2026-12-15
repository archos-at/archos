import { servesVersionInline } from '@/lib/documents/inline-version-types'
import type { DocumentVersionListResponse } from '@/lib/documents/lifecycle-types'
import type { CitationLocus, CitationRef } from './model'

export interface CitedVersion {
  documentId: string
  id: string
  number: number
}

export interface CitedVersionStanding {
  openVersionId: string | null
  newerThanCited: boolean
  draftCited: boolean
}

export const CITED_AS_TODAY: CitedVersionStanding = { openVersionId: null, newerThanCited: false, draftCited: false }

const BYTES_STATES: ReadonlySet<string> = new Set(['published', 'superseded'])

export const citedVersionOf = (
  citation: CitationRef,
  locus: CitationLocus | undefined = citation.locus
): CitedVersion | null => {
  const version = locus?.version
  const documentId = citation.document.storedDocumentId
  if (!version || !documentId) return null
  return { documentId, id: version.id, number: version.number }
}

export const citedVersionStanding = (
  cited: CitedVersion,
  listing: Pick<DocumentVersionListResponse, 'publishedVersionId' | 'versions'>,
  documentContentType?: string | null
): CitedVersionStanding => {
  const quoted = listing.versions.find((version) => version.id === cited.id)
  const draftCited = quoted !== undefined && !BYTES_STATES.has(quoted.state)
  if (!listing.publishedVersionId || cited.id === listing.publishedVersionId) return { ...CITED_AS_TODAY, draftCited }
  const current = listing.versions.find((version) => version.id === listing.publishedVersionId)
  const quotedOpens =
    quoted !== undefined &&
    !draftCited &&
    quoted.bytesReadable !== false &&
    servesVersionInline(quoted.contentType ?? documentContentType)
  return {
    openVersionId: quotedOpens ? cited.id : null,
    newerThanCited:
      !draftCited && current !== undefined && current.versionNumber > cited.number && current.bytesReadable !== false,
    draftCited,
  }
}
