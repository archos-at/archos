import { z, type ZodType } from 'zod'
import {
  connectorChatStateSchema,
  connectorListSchema,
  connectorResponseSchema,
  type ConnectorChatState,
  type ConnectorChatSwitch,
  type ConnectorList,
  type ConnectorSettingChange,
  type ConnectorView,
} from '@/lib/connectors/wire'
import { ApiRequestError } from './api-error'

const refusalSchema = z.object({ code: z.string() })

const connectorPath = (id: string): string => `/api/connectors/${encodeURIComponent(id)}`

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

export async function readConnector(id: string): Promise<ConnectorView> {
  return (await request(connectorResponseSchema, connectorPath(id))).connector
}

export function readConnectors(): Promise<ConnectorList> {
  return request(connectorListSchema, '/api/connectors')
}

export async function allowConnectorTool(id: string, tool: string): Promise<void> {
  const change: ConnectorSettingChange = { tools: [tool], setting: 'allow' }
  await request(connectorResponseSchema, `${connectorPath(id)}/settings`, change)
}

export function readChatConnectors(conversationId: string): Promise<ConnectorChatState> {
  return request(connectorChatStateSchema, chatPath(conversationId))
}

export function switchChatConnector(conversationId: string, change: ConnectorChatSwitch): Promise<ConnectorChatState> {
  return request(connectorChatStateSchema, chatPath(conversationId), change)
}
