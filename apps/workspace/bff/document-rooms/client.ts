import type { RoomResponse, RoomsListResponse } from './wire'

export type RoomsFetch = (path: string, init?: RequestInit) => Promise<Response>

export class RoomsRequestError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | null,
    message: string
  ) {
    super(message)
    this.name = 'RoomsRequestError'
  }
}

const roomsPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/rooms`
const roomPath = (documentId: string, roomId: string) => `${roomsPath(documentId)}/${encodeURIComponent(roomId)}`

export const roomsExportHref = (documentId: string): string => `${roomsPath(documentId)}/export`

const fetched: RoomsFetch = (path, init) => fetch(path, init)

async function answered<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => null)
  if (response.ok) return body as T
  const error = (body ?? {}) as { error?: string; details?: { reason?: unknown } }
  const reason = typeof error.details?.reason === 'string' ? error.details.reason : null
  throw new RoomsRequestError(response.status, reason, error.error ?? `Request failed with ${response.status}`)
}

const sent = (method: 'POST' | 'PATCH', body: unknown, signal?: AbortSignal): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
  signal,
})

export async function listRoomPages(
  documentId: string,
  query: { page?: number; cursor?: string | null; limit?: number },
  options: { signal?: AbortSignal; run?: RoomsFetch } = {}
): Promise<RoomsListResponse> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  const search = params.size > 0 ? `?${params}` : ''
  const run = options.run ?? fetched
  return answered(await run(`${roomsPath(documentId)}${search}`, { method: 'GET', signal: options.signal }))
}

export async function readRoomPage(
  documentId: string,
  page: number,
  options: { signal?: AbortSignal; run?: RoomsFetch; trigger?: 'opened' | 'retry' } = {}
): Promise<RoomsListResponse> {
  const run = options.run ?? fetched
  const trigger = options.trigger ?? 'opened'
  return answered(await run(`${roomsPath(documentId)}/read`, sent('POST', { page, trigger }, options.signal)))
}

export async function correctRoom(
  documentId: string,
  roomId: string,
  body: { points: [number, number][]; expectedRevision: number },
  options: { signal?: AbortSignal; run?: RoomsFetch } = {}
): Promise<RoomResponse> {
  const run = options.run ?? fetched
  return answered(await run(roomPath(documentId, roomId), sent('PATCH', body, options.signal)))
}

export async function revertRoomCorrection(
  documentId: string,
  roomId: string,
  correctionId: string,
  expectedRevision: number,
  options: { signal?: AbortSignal; run?: RoomsFetch } = {}
): Promise<RoomResponse> {
  const run = options.run ?? fetched
  const path = `${roomPath(documentId, roomId)}/corrections/${encodeURIComponent(correctionId)}/revert`
  return answered(await run(path, sent('POST', { expectedRevision }, options.signal)))
}
