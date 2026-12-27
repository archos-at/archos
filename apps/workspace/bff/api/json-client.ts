import { ROOM_PEER_HEADER } from '@/lib/annotations/peer-header'

export type JsonFetch = (path: string, init?: RequestInit) => Promise<Response>

type RefusalBody = Readonly<Record<string, unknown>>

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly reason: string | null = null,
    readonly details: RefusalBody | null = null,
    readonly body: RefusalBody = {}
  ) {
    super(message)
    this.name = 'RequestError'
  }
}

export async function request<T>(run: JsonFetch, path: string, init: RequestInit, parse: (value: unknown) => T): Promise<T> {
  const response = await run(path, init)
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const error = (body ?? {}) as { error?: string; code?: string; details?: RefusalBody }
    const details = error.details && typeof error.details === 'object' ? error.details : null
    const reason = typeof details?.reason === 'string' ? details.reason : null
    throw new RequestError(
      response.status,
      error.code ?? 'UNKNOWN',
      error.error ?? `Request failed with ${response.status}`,
      reason,
      details,
      error as RefusalBody
    )
  }
  return parse(body)
}

export const json = (method: string, payload: unknown, peerId?: string | null): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json', ...(peerId ? { [ROOM_PEER_HEADER]: peerId } : {}) },
  body: JSON.stringify(payload),
})
