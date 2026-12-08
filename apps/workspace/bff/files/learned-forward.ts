import 'server-only'
import { UpstreamError } from '../api/errors'
import { getBackendUrl } from '../backend-url'
import { internalServiceHeaders } from '../internal-auth'

const FORWARD_WITHIN_MS = 10_000

export const LEARNED_PATH = '/v1/documents/learned'

export async function forwardLearned(body: string, organizationId: string | null): Promise<void> {
  const url = `${getBackendUrl()}${LEARNED_PATH}`
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...internalServiceHeaders(url),
        ...(organizationId ? { 'x-organization-id': organizationId } : {}),
      },
      body,
      signal: AbortSignal.timeout(FORWARD_WITHIN_MS),
    })
  } catch (error) {
    throw new UpstreamError('The agent host could not be told what reading learned', error instanceof Error ? error.message : undefined)
  }
  if (!response.ok) throw new UpstreamError(`The agent host answered ${response.status} to what reading learned`)
}
