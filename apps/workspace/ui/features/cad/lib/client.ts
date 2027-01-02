import { cadJson, cadPathOf, cadRequest } from '@/adapters/api/cad-request'
import { cadEventSchema, type CadEvent } from '@/lib/cad/live-events'
import {
  CAD_CLOSED_STATES,
  CAD_ERROR_CODES,
  type CadConnectionView,
  type CadErrorCode,
  type CadShownView,
  type CadWorkView,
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
  reveal(projectId: string, changeId: string, path: string): Promise<void>
  work(projectId: string, callId: string, signal?: AbortSignal): Promise<CadWorkView>
}

export type ShowRequest = CadShowRequest

const OWN_PROBLEMS = [
  'no_model',
  'other_model',
  'several_models',
  'offline',
  'denied',
  'gone',
  'network',
  'already_applied',
  'inseparable',
  'not_in_preview',
  'nothing_left',
  'not_revertible',
  'not_last',
  'not_as_before',
  'unnamed',
] as const

export type CadProblem = CadErrorCode | Closed | (typeof OWN_PROBLEMS)[number]

const PROBLEMS: ReadonlySet<unknown> = new Set<CadProblem>([...CAD_ERROR_CODES, ...CAD_CLOSED_STATES, ...OWN_PROBLEMS])

const isProblem = (value: unknown): value is CadProblem => PROBLEMS.has(value)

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

const countOf = (value: unknown): number =>
  Array.isArray(value) ? value.length : typeof value === 'number' ? value : 0

export const HTTP_CAD_CLIENT: CadClient = {
  live: true,
  connection: (signal) => cadJson('/api/cad/connection', { signal }),
  createCode: () => cadJson('/api/cad/connection', { method: 'POST' }),
  createProject: async (name) =>
    (await cadJson<{ id: string }>('/api/projects', { method: 'POST', body: { name, setup: 'self' } })).id,
  removeDevice: async (deviceId) => {
    await cadRequest(`/api/cad/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' })
  },
  link: async (projectId, projectKey, choice) => {
    await cadRequest(`${cadPathOf(projectId)}/link`, { method: 'PUT', body: { projectKey, ...choice } })
  },
  unlink: async (projectId, projectKey) => {
    await cadRequest(`${cadPathOf(projectId)}/link`, { method: 'DELETE', body: { projectKey } })
  },
  sharingOn: readModelSharing,
  models: listProjectModels,
  pause: async (projectId, modelId, paused) =>
    (
      await cadJson<{ models: CadSharedModelView[] }>(`${cadPathOf(projectId)}/sharing`, {
        method: 'PUT',
        body: { modelId, paused },
      })
    ).models,
  show: async (projectId, body, signal) => {
    const answer = await cadJson<Record<string, unknown>>(`${cadPathOf(projectId)}/show`, {
      method: 'POST',
      body,
      signal,
    })
    return { shown: countOf(answer.shown), notFound: countOf(answer.notFound) }
  },
  shown: (projectId, answerId, signal) =>
    cadJson(`${cadPathOf(projectId)}/read`, { method: 'POST', body: { view: 'shown', answerId }, signal }),
  change: (projectId, changeId, signal) =>
    cadJson(`${cadPathOf(projectId)}/changes/${encodeURIComponent(changeId)}`, { signal }),
  revert: (projectId, changeId) =>
    cadJson(`${cadPathOf(projectId)}/changes/${encodeURIComponent(changeId)}/revert`, { method: 'POST' }),
  reveal: async (projectId, changeId, path) => {
    await cadRequest(`${cadPathOf(projectId)}/changes/${encodeURIComponent(changeId)}/reveal`, { method: 'POST', body: { what: path } })
  },
  work: (projectId, callId, signal) =>
    cadJson(`${cadPathOf(projectId)}/read`, { method: 'POST', body: { view: 'work', callId }, signal }),
}

export function parseCadEvent(event: unknown): CadEvent | null {
  const parsed = cadEventSchema.safeParse(event)
  return parsed.success ? parsed.data : null
}
