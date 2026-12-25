import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  UnprocessableError,
  UpstreamError,
} from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { restrictedCollectionBase } from '@/lib/authz/folder-access-rule'
import { getBackendUrl } from '@/lib/backend-proxy'
import type { Document } from '@/lib/db/schema/documents'
import { internalServiceHeaders } from '@/lib/internal-auth'
import { collectionFileRef } from './collection-file-ref'
import { indexDisagreement } from './index-in-name'
import { documentsDrawnOnPageOne } from '@/lib/sheets/drawn-documents'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { reconcileDocumentStatuses } from './reconcile-status'
import { loadForRevisions } from './revision-access'
import { parseRevisionVisualChanges, type NameAgainstTitleBlock, type RevisionVisualChanges } from './revision-compare-types'
import { PRODUCT_NAME } from '@/lib/brand'

const BACKEND_TIMEOUT_MS = 120_000

const compareUrl = (backendUrl: string, collectionName: string): string =>
  `${backendUrl}/v1/collections/${encodeURIComponent(collectionName)}/revision-compare`

export async function postToBackend(session: AuthorizedSession, url: string, body: object): Promise<Response> {
  try {
    return await agentHostFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...internalServiceHeaders(getBackendUrl()),
        'x-organization-id': session.organizationId,
        'x-user-id': session.userId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    })
  } catch {
    throw new UpstreamError('Could not reach the document service')
  }
}

export function refusalFor(status: number): Error {
  switch (status) {
    case 404:
      return new NotFoundError('That page is not available for comparison')
    case 409:
      return new ConflictError('A document has not been read yet', { reason: 'not_ingested' })
    case 400:
    case 422:
      return new BadRequestError('The document service refused this comparison')
    case 503:
      return new ServiceUnavailableError('No vision model is configured')
    default:
      return new UpstreamError('The comparison could not be made')
  }
}

export async function loadRevisionPair(session: AuthorizedSession, newerId: string, olderId: string): Promise<[Document, Document]> {
  if (newerId === olderId) throw new BadRequestError('A document is not its own earlier Fassung', { reason: 'same_document' })

  const newer = await loadForRevisions(session, newerId, 'read')
  const older = await loadForRevisions(session, olderId, 'read')
  if (newer.collectionName !== older.collectionName) {
    throw new BadRequestError('Both documents must be in the same collection', { reason: 'different_collection' })
  }
  if (!collectionFileRef(newer) || !collectionFileRef(older)) throw new NotFoundError()
  if (restrictedCollectionBase(newer.collectionName.toLowerCase()) !== null) {
    throw new UnprocessableError('Documents in a restricted folder cannot be compared by ' + PRODUCT_NAME, {
      reason: 'restricted_folder',
    })
  }
  return [newer, older]
}

async function namesAgainstTitleBlocks(session: AuthorizedSession, documents: Document[]): Promise<NameAgainstTitleBlock[]> {
  const read = await reconcileDocumentStatuses(documents, session.organizationId, 'read')
  const named = read.flatMap((document) => {
    const found = indexDisagreement(document)
    return found ? [{ document, found }] : []
  })
  if (named.length === 0) return []
  const reader = await shelfReaderFor(session, named[0].document)
  const drawn = await documentsDrawnOnPageOne(session.organizationId, named.map(({ document }) => document.id), reader)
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
