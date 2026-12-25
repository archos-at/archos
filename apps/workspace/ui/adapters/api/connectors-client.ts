import {
  connectorDirectorySchema,
  connectorListSchema,
  connectorResponseSchema,
  connectorSignInResponseSchema,
  type ConnectorAdd,
  type ConnectorDirectory,
  type ConnectorDirectoryQuery,
  type ConnectorList,
  type ConnectorSettingChange,
  type ConnectorSignInResponse,
  type ConnectorView,
} from '@/lib/connectors/wire'
import { ApiRequestError } from './api-error'

const CONNECTORS_PATH = '/api/connectors'
const connectorPath = (id: string): string => `${CONNECTORS_PATH}/${encodeURIComponent(id)}`

async function request(path: string, method: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(path, {
    method,
    signal,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (response.ok) return response
  const details = ((await response.json().catch(() => null)) as { details?: { reason?: unknown } } | null)?.details
  const reason = typeof details?.reason === 'string' ? details.reason : null
  throw new ApiRequestError(`Connector request failed: ${response.status}`, response.status, reason)
}

const connectorOf = async (response: Response): Promise<ConnectorView> =>
  connectorResponseSchema.parse(await response.json()).connector

export async function listConnectors(): Promise<ConnectorList> {
  return connectorListSchema.parse(await (await request(CONNECTORS_PATH, 'GET')).json())
}

export async function readConnector(id: string): Promise<ConnectorView> {
  return connectorOf(await request(connectorPath(id), 'GET'))
}

export async function searchDirectory({ query, offset }: ConnectorDirectoryQuery, signal?: AbortSignal): Promise<ConnectorDirectory> {
  const asked = new URLSearchParams({ ...(query ? { query } : {}), ...(offset ? { offset: String(offset) } : {}) }).toString()
  const path = `${CONNECTORS_PATH}/directory${asked && `?${asked}`}`
  return connectorDirectorySchema.parse(await (await request(path, 'GET', undefined, signal)).json())
}

export async function addConnector(input: ConnectorAdd): Promise<ConnectorView> {
  return connectorOf(await request(CONNECTORS_PATH, 'POST', input))
}

export async function removeConnector(id: string): Promise<void> {
  try {
    await request(connectorPath(id), 'DELETE')
  } catch (error) {
    const alreadyGone = error instanceof ApiRequestError && error.status === 404
    if (!alreadyGone) throw error
  }
}

export async function signInToConnector(id: string, key?: string, signal?: AbortSignal): Promise<ConnectorSignInResponse> {
  const response = await request(`${connectorPath(id)}/sign-in`, 'POST', key ? { key } : {}, signal)
  return connectorSignInResponseSchema.parse(await response.json())
}

export async function signOutOfConnector(id: string): Promise<ConnectorView> {
  return connectorOf(await request(`${connectorPath(id)}/sign-in`, 'DELETE'))
}

export async function refreshConnectorTools(id: string): Promise<ConnectorView> {
  return connectorOf(await request(`${connectorPath(id)}/tools`, 'POST'))
}

export async function changeToolSetting(id: string, change: ConnectorSettingChange): Promise<ConnectorView> {
  return connectorOf(await request(`${connectorPath(id)}/settings`, 'PUT', change))
}
