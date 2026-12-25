import type { ZodType } from 'zod'
import { json, request, type JsonFetch } from '@/lib/api/json-client'
import { applyManyResponseSchema, type ApplyManyResponse } from './apply-many-wire'
import {
  proposalListResponseSchema,
  proposalResponseSchema,
  type ApplyProposalBody,
  type ProposalListQuery,
  type ProposalListResponse,
  type ProposalResponse,
} from './types'

const defaultFetch: JsonFetch = (path, init) => fetch(path, init)

export const proposalPath = (id: string) => `/api/proposals/${encodeURIComponent(id)}`

function requestAs<T>(
  schema: ZodType<T, unknown>,
  run: JsonFetch,
  path: string,
  method: 'GET' | 'POST',
  payload?: unknown
): Promise<T> {
  return request(run, path, payload === undefined ? { method } : json(method, payload), (value) => schema.parse(value))
}

export function proposalListPath(query: ProposalListQuery): string {
  const params = new URLSearchParams()
  if (query.projectId) params.set('projectId', query.projectId)
  else params.set('shelf', 'office_shelf')
  if (query.kind) params.set('kind', query.kind)
  if (query.limit) params.set('limit', String(query.limit))
  if (query.cursor) params.set('cursor', query.cursor)
  return `/api/proposals?${params.toString()}`
}

export function listOpenProposals(
  query: ProposalListQuery,
  run: JsonFetch = defaultFetch
): Promise<ProposalListResponse> {
  return requestAs(proposalListResponseSchema, run, proposalListPath(query), 'GET')
}

export function getProposal(id: string, run: JsonFetch = defaultFetch): Promise<ProposalResponse> {
  return requestAs(proposalResponseSchema, run, proposalPath(id), 'GET')
}

export function applyProposal(id: string, run?: JsonFetch): Promise<ProposalResponse>
export function applyProposal(id: string, body: ApplyProposalBody, run?: JsonFetch): Promise<ProposalResponse>
export function applyProposal(
  id: string,
  bodyOrRun?: ApplyProposalBody | JsonFetch,
  maybeRun?: JsonFetch
): Promise<ProposalResponse> {
  const body = typeof bodyOrRun === 'function' ? undefined : bodyOrRun
  const run = (typeof bodyOrRun === 'function' ? bodyOrRun : maybeRun) ?? defaultFetch
  return requestAs(proposalResponseSchema, run, `${proposalPath(id)}/apply`, 'POST', body)
}

export function applyProposals(ids: string[], run: JsonFetch = defaultFetch): Promise<ApplyManyResponse> {
  return requestAs(applyManyResponseSchema, run, '/api/proposals/apply-many', 'POST', { proposalIds: ids })
}

export function dismissProposal(id: string, run: JsonFetch = defaultFetch): Promise<ProposalResponse> {
  return requestAs(proposalResponseSchema, run, `${proposalPath(id)}/dismiss`, 'POST')
}
