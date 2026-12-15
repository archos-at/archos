import type { DocumentVersionListResponse } from '@/lib/documents/lifecycle-types'
import type { CitedDocument } from './model'

export interface CitedVersion {
  documentId: string
  id: string
  number: number
}

export interface CitedVersionStanding {
  openVersionId: string | null
  newerThanCited: boolean
}

export const CITED_AS_TODAY: CitedVersionStanding = { openVersionId: null, newerThanCited: false }

const BYTES_STATES: ReadonlySet<string> = new Set(['published', 'superseded'])

export const citedVersionOf = (doc: CitedDocument): CitedVersion | null => {
  const version = doc.line?.version
  if (!version || !doc.storedDocumentId) return null
  return { documentId: doc.storedDocumentId, id: version.id, number: version.number }
}

export const citedVersionStanding = (
  cited: CitedVersion,
  listing: Pick<DocumentVersionListResponse, 'publishedVersionId' | 'versions'>
): CitedVersionStanding => {
  if (!listing.publishedVersionId || cited.id === listing.publishedVersionId) return CITED_AS_TODAY
  const quoted = listing.versions.find((version) => version.id === cited.id)
  const current = listing.versions.find((version) => version.id === listing.publishedVersionId)
  const quotedOpens = quoted !== undefined && BYTES_STATES.has(quoted.state) && quoted.bytesReadable !== false
  return {
    openVersionId: quotedOpens ? cited.id : null,
    newerThanCited:
      current !== undefined && current.versionNumber > cited.number && current.bytesReadable !== false,
  }
}
