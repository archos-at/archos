import { json, request } from '@/lib/api/json-client'
import type { RoomResponse, RoomsListResponse } from './wire'

const roomsPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/rooms`
const roomPath = (documentId: string, roomId: string) => `${roomsPath(documentId)}/${encodeURIComponent(roomId)}`

export const roomsExportHref = (documentId: string): string => `${roomsPath(documentId)}/export`

const sent = (method: 'POST' | 'PATCH', body: unknown, signal?: AbortSignal): RequestInit => ({
  ...json(method, body),
  signal,
})

const answered = <T>(path: string, init: RequestInit): Promise<T> =>
  request((url, options) => fetch(url, options), path, init, (body) => body as T)

export async function listRoomPages(
  documentId: string,
  query: { page?: number; cursor?: string | null; limit?: number },
  options: { signal?: AbortSignal } = {}
): Promise<RoomsListResponse> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  const search = params.size > 0 ? `?${params}` : ''
  return answered(`${roomsPath(documentId)}${search}`, { method: 'GET', signal: options.signal })
}

export async function readRoomPage(
  documentId: string,
  page: number,
  options: { signal?: AbortSignal; trigger?: 'opened' | 'retry' } = {}
): Promise<RoomsListResponse> {
  const trigger = options.trigger ?? 'opened'
  return answered(`${roomsPath(documentId)}/read`, sent('POST', { page, trigger }, options.signal))
}

export async function correctRoom(
  documentId: string,
  roomId: string,
  body: { points: [number, number][]; expectedRevision: number },
  options: { signal?: AbortSignal } = {}
): Promise<RoomResponse> {
  return answered(roomPath(documentId, roomId), sent('PATCH', body, options.signal))
}

export async function revertRoomCorrection(
  documentId: string,
  roomId: string,
  correctionId: string,
  expectedRevision: number,
  options: { signal?: AbortSignal } = {}
): Promise<RoomResponse> {
  const path = `${roomPath(documentId, roomId)}/corrections/${encodeURIComponent(correctionId)}/revert`
  return answered(path, sent('POST', { expectedRevision }, options.signal))
}
