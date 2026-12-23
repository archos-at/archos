import { cadJson, cadPathOf, cadRequest } from './cad-request'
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

export const HTTP_OFFICE_CAD_CLIENT: OfficeCadClient = {
  computers: async (signal) =>
    (await cadJson<{ computers: OfficeComputerView[] }>('/api/organization/computers', { signal })).computers,
  endComputer: async (deviceId) => {
    await cadRequest(`/api/organization/computers/${encodeURIComponent(deviceId)}`, { method: 'DELETE' })
  },
  models: (signal) => cadJson('/api/organization/model-copies', { signal }),
  pause: async (projectId, modelId, paused) => {
    await cadRequest(`${cadPathOf(projectId)}/sharing`, { method: 'PUT', body: { modelId, paused } })
  },
  deleteCopies: async (projectId, modelId) => {
    await cadRequest(`${cadPathOf(projectId)}/copies`, { method: 'DELETE', body: { modelId } })
  },
}
