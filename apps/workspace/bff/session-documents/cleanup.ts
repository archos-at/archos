import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import { getBackendUrl } from '@/lib/backend-proxy'
import { files } from '@/lib/files/client'
import { homeOf } from '@/lib/files/home'
import {
  deleteSessionDocumentsByIds,
  listSessionDocumentsForCleanup,
  SESSION_DOCUMENT_LIST_LIMIT,
} from './repository'

const BACKEND_FETCH_TIMEOUT_MS = 10_000

export interface ExternalCleanupResult {
  ok: boolean
  reason?: string
}

function describeError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 200)
}

export async function deleteSessionCollection(collectionName: string): Promise<ExternalCleanupResult> {
  const url = `${getBackendUrl()}/v1/collections/${encodeURIComponent(collectionName)}`
  try {
    const probe = await agentHostFetch(url, { method: 'GET', signal: AbortSignal.timeout(BACKEND_FETCH_TIMEOUT_MS) })
    if (probe.status === 404 || probe.status === 503) return { ok: true }
    if (!probe.ok) {
      return { ok: false, reason: `collection probe of ${collectionName} answered ${probe.status}` }
    }
    const response = await agentHostFetch(url, { method: 'DELETE', signal: AbortSignal.timeout(BACKEND_FETCH_TIMEOUT_MS) })
    if (response.ok || response.status === 404) return { ok: true }
    return { ok: false, reason: `collection delete of ${collectionName} answered ${response.status}` }
  } catch (error) {
    return { ok: false, reason: `collection delete of ${collectionName}: ${describeError(error)}` }
  }
}

export interface SessionDocumentPurgeResult {
  ok: boolean
  purged: number
  retained: number
  failures: string[]
}

export async function purgeSessionDocuments(
  conversationId: string,
  organizationId: string,
): Promise<SessionDocumentPurgeResult> {
  const home = homeOf({ scope: 'session', projectId: null, conversationId, ownerUserId: null })
  try {
    await files.forgetHome(organizationId, home)
  } catch (error) {
    const kept = await listSessionDocumentsForCleanup(conversationId, organizationId)
    return { ok: false, purged: 0, retained: kept.length, failures: [`${home}: ${describeError(error)}`] }
  }

  const deleted = new Set<string>()
  for (;;) {
    const page = await listSessionDocumentsForCleanup(conversationId, organizationId)
    const ids = page.map((doc) => doc.id).filter((id) => !deleted.has(id))
    if (ids.length === 0) break
    await deleteSessionDocumentsByIds(ids, organizationId, conversationId)
    for (const id of ids) deleted.add(id)
    if (page.length < SESSION_DOCUMENT_LIST_LIMIT) break
  }
  return { ok: true, purged: deleted.size, retained: 0, failures: [] }
}
