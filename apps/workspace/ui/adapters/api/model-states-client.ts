import { ApiRequestError } from './api-error'
import type { CadSharedModelView, CadStateView } from '@/lib/cad/states/state-wire'

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  if (!response.ok) throw new ApiRequestError(`Request failed: ${response.status}`, response.status)
  return (await response.json()) as T
}

const read = <T>(projectId: string, body: object, signal?: AbortSignal): Promise<T> =>
  ask(`/api/projects/${encodeURIComponent(projectId)}/cad/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })

export const listProjectModels = (projectId: string, signal?: AbortSignal): Promise<CadSharedModelView[]> =>
  read(projectId, { view: 'models' }, signal)

export const listModelStates = (projectId: string, modelId: string, signal?: AbortSignal): Promise<CadStateView[]> =>
  read(projectId, { view: 'states', modelId }, signal)

const SHARING = '/api/organization/model-sharing'

export const readModelSharing = async (signal?: AbortSignal): Promise<boolean> =>
  (await ask<{ on: boolean }>(SHARING, { signal })).on

export const saveModelSharing = async (on: boolean): Promise<boolean> =>
  (
    await ask<{ on: boolean }>(SHARING, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ on }),
    })
  ).on
