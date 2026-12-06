import type { ZodType } from 'zod'
import {
  planCheckListResponseSchema,
  planCheckPath,
  planCheckViewSchema,
  type CreatePlanCheckRequest,
  type PlanCheckListResponse,
  type PlanCheckView,
  type UpdatePlanCheckRequest,
} from './wire'

export type PlanCheckFetch = (path: string, init?: RequestInit) => Promise<Response>

const defaultFetch: PlanCheckFetch = (path, init) => fetch(path, init)

/** A refused request: the UI words it from `status` and `reason`, never from the server's text. */
export class PlanCheckRequestError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | null
  ) {
    super(`plan check request failed with ${status}${reason ? ` (${reason})` : ''}`)
    this.name = 'PlanCheckRequestError'
  }
}

async function send<T>(schema: ZodType<T, unknown>, run: PlanCheckFetch, path: string, method: string, payload?: unknown): Promise<T> {
  const init: RequestInit =
    payload === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }
  const response = await run(path, init)
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const details = (body as { details?: { reason?: unknown } } | null)?.details
    throw new PlanCheckRequestError(response.status, typeof details?.reason === 'string' ? details.reason : null)
  }
  return schema.parse(body)
}

export function planCheckClient(run: PlanCheckFetch = defaultFetch) {
  return {
    list: (projectId: string): Promise<PlanCheckListResponse> =>
      send(planCheckListResponseSchema, run, planCheckPath(projectId), 'GET'),
    get: (projectId: string, checkId: string): Promise<PlanCheckView> =>
      send(planCheckViewSchema, run, planCheckPath(projectId, checkId), 'GET'),
    create: (projectId: string, input: CreatePlanCheckRequest): Promise<PlanCheckView> =>
      send(planCheckViewSchema, run, planCheckPath(projectId), 'POST', input),
    update: (projectId: string, checkId: string, patch: UpdatePlanCheckRequest): Promise<PlanCheckView> =>
      send(planCheckViewSchema, run, planCheckPath(projectId, checkId), 'PATCH', patch),
    start: (projectId: string, checkId: string): Promise<PlanCheckView> =>
      send(planCheckViewSchema, run, planCheckPath(projectId, checkId, 'start'), 'POST'),
    cancel: (projectId: string, checkId: string): Promise<PlanCheckView> =>
      send(planCheckViewSchema, run, planCheckPath(projectId, checkId, 'cancel'), 'POST', {}),
  }
}

export type PlanCheckClient = ReturnType<typeof planCheckClient>
