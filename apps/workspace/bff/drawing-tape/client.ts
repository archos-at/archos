import { ROOM_PEER_HEADER } from '@/lib/annotations/peer-header'
import {
  keepRoomsPath,
  keepRoomsResponseSchema,
  measurePath,
  measureResponseSchema,
  type KeepRoomsRequest,
  type KeepRoomsResponse,
  type MeasureRequest,
  type MeasureResponse,
} from './wire'

export type TapeFetch = (path: string, init?: RequestInit) => Promise<Response>

export class TapeRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'TapeRequestError'
  }
}

async function posted(run: TapeFetch, path: string, body: unknown, peerId?: string | null): Promise<unknown> {
  const response = await run(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(peerId ? { [ROOM_PEER_HEADER]: peerId } : {}) },
    body: JSON.stringify(body),
  })
  const answer: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = (answer ?? {}) as { error?: string; code?: string }
    throw new TapeRequestError(
      response.status,
      error.code ?? 'UNKNOWN',
      error.error ?? `Request failed with ${response.status}`
    )
  }
  return answer
}

export async function measureOnSheet(
  documentId: string,
  body: MeasureRequest,
  run: TapeFetch = (path, init) => fetch(path, init)
): Promise<MeasureResponse> {
  return measureResponseSchema.parse(await posted(run, measurePath(documentId), body))
}

export async function keepDetectedRooms(
  documentId: string,
  body: KeepRoomsRequest,
  peerId: string | null = null,
  run: TapeFetch = (path, init) => fetch(path, init)
): Promise<KeepRoomsResponse> {
  return keepRoomsResponseSchema.parse(await posted(run, keepRoomsPath(documentId), body, peerId))
}
