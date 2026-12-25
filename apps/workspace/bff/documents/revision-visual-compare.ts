import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getBackendUrl } from '@/lib/backend-proxy'
import type { Document } from '@/lib/db/schema/documents'
import { documentsDrawnOnPageOne } from '@/lib/sheets/drawn-documents'
import { arrivedNameIndexOf } from './arrived-name-index'
import { indexDisagreement } from './index-in-name'
import { reconcileDocumentStatuses } from './reconcile-status'
import { loadRevisionPair, postToBackend, refusalFor } from './revision-compare-service'
import { parseRevisionVisualChanges, type NameAgainstTitleBlock, type RevisionVisualChanges } from './revision-compare-types'

const compareUrl = (backendUrl: string, collectionName: string): string =>
  `${backendUrl}/v1/collections/${encodeURIComponent(collectionName)}/revision-compare`

async function namesAgainstTitleBlocks(session: AuthorizedSession, documents: Document[]): Promise<NameAgainstTitleBlock[]> {
  const read = await reconcileDocumentStatuses(documents, session.organizationId, 'read')
  const named = read.flatMap((document) => {
    const found = indexDisagreement({ ...document, arrivedNameIndex: arrivedNameIndexOf(document.metadata) })
    return found ? [{ document, found }] : []
  })
  const drawn = await documentsDrawnOnPageOne(session.organizationId, named.map(({ document }) => document.id))
  return named.flatMap(({ document, found }) =>
    drawn.has(document.id) ? [{ name: found.name, name_says_index: found.inName, title_block_says_index: found.titleBlock }] : [],
  )
}

export async function compareRevisionVisually(
  session: AuthorizedSession,
  newerId: string,
  olderId: string,
  page: number,
): Promise<RevisionVisualChanges & { older_name: string; newer_name: string }> {
  const [newer, older] = await loadRevisionPair(session, newerId, olderId)
  const response = await postToBackend(session, compareUrl(getBackendUrl(), newer.collectionName), {
    older: older.filename,
    newer: newer.filename,
    older_id: older.id,
    newer_id: newer.id,
    page,
  })
  if (!response.ok) {
    console.warn('[Fassung compare] backend refused:', response.status)
    throw refusalFor(response.status)
  }
  const raw: unknown = await response.json().catch(() => null)
  const disagreements = await namesAgainstTitleBlocks(session, [older, newer]).catch((error: unknown) => {
    console.warn('[Fassung compare] the file names were not held against the title blocks:', error)
    return []
  })
  return {
    ...parseRevisionVisualChanges(raw),
    older_name: older.filename,
    newer_name: newer.filename,
    ...(disagreements.length > 0 && { index_disagreements: disagreements }),
  }
}
