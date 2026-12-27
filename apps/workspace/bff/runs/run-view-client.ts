import { runViewSchema, type RunView } from './run-ledger-types'

export type RunViewFetch = (input: string, init?: RequestInit) => Promise<Response>

export class RunViewError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'RunViewError'
  }
}

export function runViewPath(projectId: string, runId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}`
}

export async function fetchRunView(
  projectId: string,
  runId: string,
  run: RunViewFetch = (input, init) => fetch(input, init)
): Promise<RunView> {
  return requestRunView(run, runViewPath(projectId, runId), 'GET')
}

export async function fetchLiveRunView(
  projectId: string,
  runId: string,
  run: RunViewFetch = (input, init) => fetch(input, init)
): Promise<RunView> {
  return requestRunView(run, `${runViewPath(projectId, runId)}?include=stream`, 'GET')
}

export async function fetchDatedRunView(
  projectId: string,
  runId: string,
  run: RunViewFetch = (input, init) => fetch(input, init)
): Promise<RunView> {
  return requestRunView(run, `${runViewPath(projectId, runId)}?include=times`, 'GET')
}

export function runCancelPath(projectId: string, runId: string): string {
  return `${runViewPath(projectId, runId)}/cancel`
}

export async function cancelRun(
  projectId: string,
  runId: string,
  run: RunViewFetch = (input, init) => fetch(input, init)
): Promise<RunView> {
  return requestRunView(run, runCancelPath(projectId, runId), 'POST')
}

async function requestRunView(
  run: RunViewFetch,
  path: string,
  method: 'GET' | 'POST'
): Promise<RunView> {
  const response = await run(path, {
    method,
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  })
  if (!response.ok) {
    throw new RunViewError(response.status, `Run view request failed with ${response.status}`)
  }
  const payload: unknown = await response.json()
  return runViewSchema.parse(payload)
}
