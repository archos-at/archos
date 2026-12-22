import { ApiRequestError } from '@/adapters/api/api-error'
import { cadEventSchema, type CadEvent } from '@/lib/cad/live-events'
import type {
  CadConnectionView,
  CadErrorCode,
  CadShownView,
  CadWorkView,
} from '@/lib/cad/wire'
import type { CadShowRequest } from '@/lib/cad/show-wire'
import type { CadCode } from '@/lib/cad/link-wire'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import { listProjectModels, readModelSharing } from '@/adapters/api/model-states-client'
import type { ChangeOnCard, Closed } from './change-decision'

export interface CadShown {
  shown: number
  notFound: number
}

export interface CadLinkChoice {
  sameModelAs?: string
  shares?: boolean
}

export interface CadClient {
  readonly live: boolean
  connection(signal?: AbortSignal): Promise<CadConnectionView>
  createCode(): Promise<CadCode>
  createProject(name: string): Promise<string>
  removeDevice(deviceId: string): Promise<void>
  link(projectId: string, projectKey: string, choice?: CadLinkChoice): Promise<void>
  unlink(projectId: string, projectKey: string): Promise<void>
  sharingOn(signal?: AbortSignal): Promise<boolean>
  models(projectId: string, signal?: AbortSignal): Promise<CadSharedModelView[]>
  pause(projectId: string, modelId: string, paused: boolean): Promise<CadSharedModelView[]>
  show(projectId: string, input: ShowRequest, signal?: AbortSignal): Promise<CadShown>
  shown(projectId: string, answerId: string, signal?: AbortSignal): Promise<CadShownView>
  change(projectId: string, changeId: string, signal?: AbortSignal): Promise<ChangeOnCard>
  revert(projectId: string, changeId: string): Promise<ChangeOnCard>
  work(projectId: string, callId: string, signal?: AbortSignal): Promise<CadWorkView>
}

export type ShowRequest = CadShowRequest

export type CadProblem =
  | CadErrorCode
  | Closed
  | 'no_model'
  | 'several_models'
  | 'offline'
  | 'denied'
  | 'gone'
  | 'network'
  | 'already_applied'
  | 'inseparable'
  | 'not_in_preview'
  | 'nothing_left'
  | 'not_revertible'
  | 'not_last'
  | 'not_as_before'
  | 'unnamed'

const PROBLEMS: Readonly<Record<CadProblem, true>> = {
  no_model: true,
  several_models: true,
  offline: true,
  denied: true,
  gone: true,
  network: true,
  drift: true,
  refused: true,
  invalid: true,
  archicad: true,
  unavailable: true,
  drawing: true,
  timeout: true,
  unlicensed: true,
  internal: true,
  superseded: true,
  dismissed: true,
  withdrawn: true,
  already_applied: true,
  inseparable: true,
  not_in_preview: true,
  nothing_left: true,
  not_revertible: true,
  not_last: true,
  not_as_before: true,
  unnamed: true,
}

const isProblem = (value: unknown): value is CadProblem =>
  typeof value === 'string' && Object.hasOwn(PROBLEMS, value)

export const problemNamed = (reason: string | null): CadProblem =>
  isProblem(reason) ? reason : 'internal'

/** Why a request was refused. A refusal with a reason nobody worded is never one to simply repeat. */
export function problemOf(error: unknown): CadProblem {
  const refusal = record(error)
  const status = refusal?.status
  if (typeof status !== 'number') return 'network'
  const reason = refusal?.reason ?? record(refusal?.details)?.reason
  if (isProblem(reason)) return reason
  if (status === 401 || status === 403) return 'denied'
  if (status === 404) return 'gone'
  return typeof reason === 'string' || status < 500 ? 'unnamed' : 'internal'
}

export const isAbort = (error: unknown): boolean =>
  error instanceof Error && error.name === 'AbortError'

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

async function request(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {}
): Promise<Response> {
  const response = await fetch(path, {
    method: init.method,
    signal: init.signal,
    ...(init.body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.body) }),
  })
  if (response.ok) return response
  const details = record(record(await response.json().catch(() => null))?.details)
  const reason = typeof details?.reason === 'string' ? details.reason : null
  throw new ApiRequestError(
    `CAD request failed: ${response.status}`,
    response.status,
    reason,
    details
  )
}

const json = async <T>(path: string, init?: Parameters<typeof request>[1]): Promise<T> =>
  (await (await request(path, init)).json()) as T

const ofProject = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}/cad`

const countOf = (value: unknown): number =>
  Array.isArray(value) ? value.length : typeof value === 'number' ? value : 0

export const HTTP_CAD_CLIENT: CadClient = {
  live: true,
  connection: (signal) => json('/api/cad/connection', { signal }),
  createCode: () => json('/api/cad/connection', { method: 'POST' }),
  createProject: async (name) =>
    (await json<{ id: string }>('/api/projects', { method: 'POST', body: { name, setup: 'self' } })).id,
  removeDevice: async (deviceId) => {
    await request(`/api/cad/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' })
  },
  link: async (projectId, projectKey, choice) => {
    await request(`${ofProject(projectId)}/link`, { method: 'PUT', body: { projectKey, ...choice } })
  },
  unlink: async (projectId, projectKey) => {
    await request(`${ofProject(projectId)}/link`, { method: 'DELETE', body: { projectKey } })
  },
  sharingOn: readModelSharing,
  models: listProjectModels,
  pause: async (projectId, modelId, paused) =>
    (
      await json<{ models: CadSharedModelView[] }>(`${ofProject(projectId)}/sharing`, {
        method: 'PUT',
        body: { modelId, paused },
      })
    ).models,
  show: async (projectId, body, signal) => {
    const answer = await json<Record<string, unknown>>(`${ofProject(projectId)}/show`, {
      method: 'POST',
      body,
      signal,
    })
    return { shown: countOf(answer.shown), notFound: countOf(answer.notFound) }
  },
  shown: (projectId, answerId, signal) =>
    json(`${ofProject(projectId)}/read`, { method: 'POST', body: { view: 'shown', answerId }, signal }),
  change: (projectId, changeId, signal) =>
    json(`${ofProject(projectId)}/changes/${encodeURIComponent(changeId)}`, { signal }),
  revert: (projectId, changeId) =>
    json(`${ofProject(projectId)}/changes/${encodeURIComponent(changeId)}/revert`, { method: 'POST' }),
  work: (projectId, callId, signal) =>
    json(`${ofProject(projectId)}/read`, { method: 'POST', body: { view: 'work', callId }, signal }),
}

export function parseCadEvent(event: unknown): CadEvent | null {
  const parsed = cadEventSchema.safeParse(event)
  return parsed.success ? parsed.data : null
}
