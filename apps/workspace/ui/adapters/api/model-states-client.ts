import { cadJson, cadPathOf } from './cad-request'
import type { CadSharedModelView, CadStateView } from '@/lib/cad/states/state-wire'
import type { ModelSharingStanding } from '@/lib/organizations/organization-wire'

const read = <T>(projectId: string, body: object, signal?: AbortSignal): Promise<T> =>
  cadJson(`${cadPathOf(projectId)}/read`, { method: 'POST', body, signal })

export const listProjectModels = (projectId: string, signal?: AbortSignal): Promise<CadSharedModelView[]> =>
  read(projectId, { view: 'models' }, signal)

export const listModelStates = (projectId: string, modelId: string, signal?: AbortSignal): Promise<CadStateView[]> =>
  read(projectId, { view: 'states', modelId }, signal)

const SHARING = '/api/organization/model-sharing'

export const readModelSharing = async (signal?: AbortSignal): Promise<boolean> =>
  (await cadJson<{ on: boolean }>(SHARING, { signal })).on

export const saveModelSharing = (on: boolean): Promise<ModelSharingStanding> => cadJson<ModelSharingStanding>(SHARING, { method: 'PUT', body: { on } })
