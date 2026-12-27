import type { ZodType } from 'zod'
import { json, request, type JsonFetch } from '@/lib/api/json-client'
import {
  rootSortRunSchema,
  rootSortSummarySchema,
  type KeptMove,
  type RootSortRunView,
  type RootSortShelf,
  type RootSortSummary,
} from './root-sort-types'

const defaultFetch: JsonFetch = (path, init) => fetch(path, init)

export function rootSortPath(shelf: RootSortShelf): string {
  return shelf.kind === 'project'
    ? `/api/projects/${encodeURIComponent(shelf.projectId)}/root-sort`
    : '/api/office-shelf/root-sort'
}

export const rootSortRunPath = (runId: string) => `/api/root-sort-runs/${encodeURIComponent(runId)}`

function requestAs<T>(
  schema: ZodType<T, unknown>,
  run: JsonFetch,
  path: string,
  method: 'GET' | 'POST',
  payload?: unknown
): Promise<T> {
  return request(run, path, payload === undefined ? { method } : json(method, payload), (value) => schema.parse(value))
}

export function fetchRootSortSummary(shelf: RootSortShelf, run: JsonFetch = defaultFetch): Promise<RootSortSummary> {
  return requestAs(rootSortSummarySchema, run, rootSortPath(shelf), 'GET')
}

export function startRootSort(shelf: RootSortShelf, run: JsonFetch = defaultFetch): Promise<RootSortRunView> {
  return requestAs(rootSortRunSchema, run, rootSortPath(shelf), 'POST')
}

export function fetchRootSortRun(runId: string, run: JsonFetch = defaultFetch): Promise<RootSortRunView> {
  return requestAs(rootSortRunSchema, run, rootSortRunPath(runId), 'GET')
}

export function applyRootSortRun(
  runId: string,
  keep: readonly KeptMove[],
  run: JsonFetch = defaultFetch
): Promise<RootSortRunView> {
  return requestAs(rootSortRunSchema, run, `${rootSortRunPath(runId)}/apply`, 'POST', { keep })
}

export function undoRootSortRun(runId: string, run: JsonFetch = defaultFetch): Promise<RootSortRunView> {
  return requestAs(rootSortRunSchema, run, `${rootSortRunPath(runId)}/undo`, 'POST')
}

export function cancelRootSortRun(runId: string, run: JsonFetch = defaultFetch): Promise<RootSortRunView> {
  return requestAs(rootSortRunSchema, run, `${rootSortRunPath(runId)}/cancel`, 'POST')
}
