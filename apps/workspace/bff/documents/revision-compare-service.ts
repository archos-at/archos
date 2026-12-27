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
import { loadForRevisions } from './revision-access'
import { PRODUCT_NAME } from '@/lib/brand'

const BACKEND_TIMEOUT_MS = 120_000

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
