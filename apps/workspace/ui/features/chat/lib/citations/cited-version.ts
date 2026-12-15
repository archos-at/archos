import type { DocumentVersionListResponse, DocumentVersionView } from '@/lib/documents/lifecycle-types'
import type { CitedDocument } from './model'

export interface CitedVersion {
  documentId: string
  id?: string
  number?: number
  contentHash?: string
}

export interface CitedVersionStanding {
  openVersionId: string | null
  newerThanCited: boolean
  citedNumber: number | null
}

export const CITED_AS_TODAY: CitedVersionStanding = { openVersionId: null, newerThanCited: false, citedNumber: null }

const BYTES_STATES: ReadonlySet<string> = new Set(['published', 'superseded'])

export const citedVersionOf = (doc: CitedDocument): CitedVersion | null => {
  const version = doc.line?.version
  if (!version || !doc.storedDocumentId) return null
  if (version.id !== undefined && version.number !== undefined) {
    return { documentId: doc.storedDocumentId, id: version.id, number: version.number }
  }
  if (version.content_hash === undefined) return null
  return { documentId: doc.storedDocumentId, contentHash: version.content_hash }
}

export const citedVersionKey = (cited: CitedVersion): string => cited.id ?? `hash:${cited.contentHash}`

interface Quoted {
  id: string
  number: number
  view: DocumentVersionView | undefined
}

const quotedVersion = (
  cited: CitedVersion,
  { publishedVersionId, versions }: Pick<DocumentVersionListResponse, 'publishedVersionId' | 'versions'>
): Quoted | null => {
  if (cited.id !== undefined && cited.number !== undefined) {
    return { id: cited.id, number: cited.number, view: versions.find((version) => version.id === cited.id) }
  }
  if (cited.contentHash === undefined) return null
  const same = versions.filter((version) => version.contentHash === cited.contentHash)
  const view = same.find((version) => version.id === publishedVersionId) ?? same[0]
  return view ? { id: view.id, number: view.versionNumber, view } : null
}

export const citedVersionStanding = (
  cited: CitedVersion,
  listing: Pick<DocumentVersionListResponse, 'publishedVersionId' | 'versions'>
): CitedVersionStanding => {
  const quoted = quotedVersion(cited, listing)
  if (!quoted || !listing.publishedVersionId || quoted.id === listing.publishedVersionId) return CITED_AS_TODAY
  const current = listing.versions.find((version) => version.id === listing.publishedVersionId)
  const view = quoted.view
  const quotedOpens = view !== undefined && BYTES_STATES.has(view.state) && view.bytesReadable !== false
  return {
    openVersionId: quotedOpens ? quoted.id : null,
    newerThanCited:
      current !== undefined && current.versionNumber > quoted.number && current.bytesReadable !== false,
    citedNumber: quoted.number,
  }
}
