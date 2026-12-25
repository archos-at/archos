import { json, request, type JsonFetch } from '@/lib/api/json-client'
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

const fetched: JsonFetch = (path, init) => fetch(path, init)

export function measureOnSheet(documentId: string, body: MeasureRequest, run: JsonFetch = fetched): Promise<MeasureResponse> {
  return request(run, measurePath(documentId), json('POST', body), (value) => measureResponseSchema.parse(value))
}

export function keepDetectedRooms(
  documentId: string,
  body: KeepRoomsRequest,
  peerId: string | null = null,
  run: JsonFetch = fetched
): Promise<KeepRoomsResponse> {
  return request(run, keepRoomsPath(documentId), json('POST', body, peerId), (value) => keepRoomsResponseSchema.parse(value))
}
