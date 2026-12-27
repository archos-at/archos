import { ApiRequestError } from './api-error'

interface CadRequest {
  method?: string
  body?: unknown
  signal?: AbortSignal
}

export async function cadRequest(path: string, { method, body, signal }: CadRequest = {}): Promise<Response> {
  const response = await fetch(path, {
    method,
    signal,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (response.ok) return response
  const answer = (await response.json().catch(() => null)) as { details?: Record<string, unknown> } | null
  const details = answer?.details ?? null
  const reason = typeof details?.reason === 'string' ? details.reason : null
  throw new ApiRequestError(`CAD request failed: ${response.status}`, response.status, reason, details)
}

export const cadJson = async <T>(path: string, init?: CadRequest): Promise<T> => (await (await cadRequest(path, init)).json()) as T

export const cadPathOf = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}/cad`
