import { request, type JsonFetch } from '@/lib/api/json-client'
import {
  turnChangesResponseSchema,
  undoChangeResponseSchema,
  type TurnChangesResponse,
  type UndoChangeResponse,
} from './types'

const run: JsonFetch = (path, init) => fetch(path, init)

export function getTurnChanges(conversationId: string, messageId: string): Promise<TurnChangesResponse> {
  const path = `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/changes`
  return request(run, path, { method: 'GET' }, (body) => turnChangesResponseSchema.parse(body))
}

export function undoChange(id: string): Promise<UndoChangeResponse> {
  return request(run, `/api/piloti-changes/${encodeURIComponent(id)}/undo`, { method: 'POST' }, (body) =>
    undoChangeResponseSchema.parse(body)
  )
}
