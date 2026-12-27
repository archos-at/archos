import { InternalServiceUnavailableError, internalServiceHeaders } from '@/lib/internal-auth'

/** None where the token may not go: unset, or the address is plain HTTP to a host outside. */
function serviceHeaders(url: string): Record<string, string> {
  try {
    return internalServiceHeaders(url)
  } catch (error) {
    if (error instanceof InternalServiceUnavailableError) return {}
    throw error
  }
}

/** Every call to the agent host goes through here, so none leaves without the service headers. */
export function agentHostFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = { ...serviceHeaders(url), ...(init.headers as Record<string, string> | undefined) }
  return fetch(url, Object.keys(headers).length > 0 ? { ...init, headers } : init)
}
