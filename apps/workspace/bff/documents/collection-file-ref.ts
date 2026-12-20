import type { DocumentAuthor } from '@/lib/db/schema/documents'
import { isNamespacedAgentDocument } from './agent-namespace'

declare const humanAuthored: unique symbol

export interface CollectionFileRef {
  readonly collectionName: string
  readonly filename: string
  readonly documentId: string | null
  readonly [humanAuthored]: true
}

export interface AuthoredDocumentRow {
  id: string | null
  collectionName: string
  filename: string
  authoredBy: DocumentAuthor
  authoredByProducer: string | null
  publishedVersionId: string | null
}

export function collectionFileRef(row: AuthoredDocumentRow): CollectionFileRef | null {
  if (row.authoredBy !== 'user') {
    if (!row.publishedVersionId) return null
    if (!isNamespacedAgentDocument(row)) return null
  }
  return { collectionName: row.collectionName, filename: row.filename, documentId: row.id } as CollectionFileRef
}

export const collectionDocumentsUrl = (backendUrl: string, ref: CollectionFileRef): string =>
  `${backendUrl}/v1/collections/${encodeURIComponent(ref.collectionName)}/documents`

export const collectionFileUrl = (backendUrl: string, ref: CollectionFileRef, suffix: string): string =>
  ref.documentId
    ? `${collectionDocumentsUrl(backendUrl, ref)}/by-id/${encodeURIComponent(ref.documentId)}${suffix}`
    : `${collectionDocumentsUrl(backendUrl, ref)}/${encodeURIComponent(ref.filename)}${suffix}`
