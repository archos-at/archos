import { json, request, type JsonFetch } from '@/lib/api/json-client'
import {
  intakeBuildingResponseSchema,
  intakeDecisionsResponseSchema,
  intakeResponseSchema,
  setupStepResponseSchema,
  type BuildingRequestOperation,
  type IntakeBuildingResponse,
  type IntakeDecision,
  type IntakeDecisionResult,
  type IntakeView,
  type SetupStep,
  type StartIntakeRequest,
} from './types'

const defaultFetch: JsonFetch = (path, init) => fetch(path, init)

export const projectIntakePath = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/intake`

export interface ProjectIntakeClient {
  get(projectId: string): Promise<IntakeView>
  start(projectId: string, body: StartIntakeRequest): Promise<IntakeView>
  decide(projectId: string, decisions: IntakeDecision[]): Promise<{ results: IntakeDecisionResult[]; intake: IntakeView }>
  changeBuilding(projectId: string, operation: BuildingRequestOperation): Promise<IntakeBuildingResponse>
  complete(projectId: string): Promise<IntakeView>
  saveStep(projectId: string, step: SetupStep): Promise<SetupStep>
}

export function createProjectIntakeClient(fetchImpl: JsonFetch = defaultFetch): ProjectIntakeClient {
  const view = (path: string, init: RequestInit) =>
    request(fetchImpl, path, init, (value) => intakeResponseSchema.parse(value).intake)
  return {
    get: (projectId) => view(projectIntakePath(projectId), { method: 'GET' }),
    start: (projectId, body) => view(projectIntakePath(projectId), json('POST', body)),
    decide: (projectId, decisions) =>
      request(fetchImpl, `${projectIntakePath(projectId)}/decisions`, json('POST', { decisions }), (value) =>
        intakeDecisionsResponseSchema.parse(value)
      ),
    changeBuilding: (projectId, operation) =>
      request(fetchImpl, `${projectIntakePath(projectId)}/buildings`, json('POST', { operation }), (value) =>
        intakeBuildingResponseSchema.parse(value)
      ),
    complete: (projectId) => view(`${projectIntakePath(projectId)}/complete`, { method: 'POST' }),
    saveStep: (projectId, step) =>
      request(fetchImpl, `${projectIntakePath(projectId)}/step`, json('PUT', { step }), (value) => setupStepResponseSchema.parse(value).step),
  }
}
