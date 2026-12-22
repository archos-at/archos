import { ApiRequestError } from './api-error'
import type { OfficeComputerView, OfficeModelView } from '@/lib/cad/office-wire'

export interface OfficeModels {
  models: OfficeModelView[]
  hidden: number
}

export interface OfficeCadClient {
  computers(signal?: AbortSignal): Promise<OfficeComputerView[]>
  endComputer(deviceId: string): Promise<void>
  models(signal?: AbortSignal): Promise<OfficeModels>
  pause(projectId: string, modelId: string, paused: boolean): Promise<void>
  deleteCopies(projectId: string, modelId: string): Promise<void>
}

async function ask(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init)
  if (response.ok) return response
  const body = (await response.json().catch(() => null)) as { details?: { reason?: unknown } } | null
  const reason = body?.details?.reason
  throw new ApiRequestError(`Request failed: ${response.status}`, response.status, typeof reason === 'string' ? reason : null)
}

const sent = (method: string, body: object): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const ofProject = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}/cad`

export const HTTP_OFFICE_CAD_CLIENT: OfficeCadClient = {
  computers: async (signal) => {
    const answer = (await (await ask('/api/organization/computers', { signal })).json()) as { computers: OfficeComputerView[] }
    return answer.computers
  },
  endComputer: async (deviceId) => {
    await ask(`/api/organization/computers/${encodeURIComponent(deviceId)}`, { method: 'DELETE' })
  },
  models: async (signal) => (await (await ask('/api/organization/model-copies', { signal })).json()) as OfficeModels,
  pause: async (projectId, modelId, paused) => {
    await ask(`${ofProject(projectId)}/sharing`, sent('PUT', { modelId, paused }))
  },
  deleteCopies: async (projectId, modelId) => {
    await ask(`${ofProject(projectId)}/copies`, sent('DELETE', { modelId }))
  },
}
