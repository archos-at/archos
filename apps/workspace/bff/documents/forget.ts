import 'server-only'
import { UpstreamError } from '@/lib/api/errors'
import { getBackendUrl } from '@/lib/backend-proxy'
import type { Document } from '@/lib/db/schema/documents'
import { files } from '@/lib/files/client'
import { blobsKeptWithDocument } from '@/lib/files/kept-with-document'
import { listFileIdsOnlyOf } from './forget-repository'

const BACKEND_FETCH_TIMEOUT_MS = 10_000

export async function forgetDocumentOrKeepRow(documentId: string, organizationId: string): Promise<void> {
  try {
    const fileIds = await listFileIdsOnlyOf(documentId, organizationId)
    const blobs = await blobsKeptWithDocument(organizationId, documentId)
    await files.forgetDocument(organizationId, documentId)
    for (const fileId of new Set([...fileIds, ...blobs])) await files.forgetFile(organizationId, fileId)
  } catch (error) {
    console.error('[documents] delete aborted, row retained for retry:', documentId, String(error).slice(0, 200))
    throw new UpstreamError('Deleting the document failed; nothing was removed. Please try again.')
  }
}

export async function forgetLearnedFacts(doc: Pick<Document, 'id' | 'collectionName' | 'filename'>): Promise<boolean> {
  try {
    const response = await fetch(`${getBackendUrl()}/v1/collections/${encodeURIComponent(doc.collectionName)}/documents`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file_ids: [doc.filename],
        documents: [{ id: doc.id, file_name: doc.filename }],
        permanent: true,
      }),
      signal: AbortSignal.timeout(BACKEND_FETCH_TIMEOUT_MS),
    })
    if (response.ok) return true
    console.warn(`[documents] the facts learned from ${doc.id} were kept: HTTP ${response.status}`)
    return false
  } catch (error) {
    console.warn(`[documents] the facts learned from ${doc.id} were kept:`, String(error).slice(0, 200))
    return false
  }
}
