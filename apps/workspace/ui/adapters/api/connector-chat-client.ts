import { z, type ZodType } from 'zod'
import {
  connectorChatStateSchema,
  type ConnectorChatState,
  type ConnectorChatSwitch,
} from '@/lib/connectors/wire'
import { ApiRequestError } from './api-error'

const refusalSchema = z.object({ code: z.string() })

const chatPath = (conversationId: string): string => `/api/conversations/${encodeURIComponent(conversationId)}/connectors`

async function request<T>(schema: ZodType<T, unknown>, path: string, change?: unknown): Promise<T> {
  const response = await fetch(
    path,
    change === undefined
      ? undefined
      : { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) }
  )
  if (!response.ok) {
    const refusal = refusalSchema.safeParse(await response.json().catch(() => null))
    throw new ApiRequestError(`Request failed: ${response.status}`, response.status, refusal.data?.code ?? null)
  }
  return schema.parse(await response.json())
}

export function readChatConnectors(conversationId: string): Promise<ConnectorChatState> {
  return request(connectorChatStateSchema, chatPath(conversationId))
}

export function switchChatConnector(conversationId: string, change: ConnectorChatSwitch): Promise<ConnectorChatState> {
  return request(connectorChatStateSchema, chatPath(conversationId), change)
}
