import type {
  PartyAddressCreateInput,
  PartyAddressResultView,
  ProjectPartiesView,
} from '@/lib/project-parties/project-parties-wire'
import { ApiRequestError } from './api-error'

const enc = encodeURIComponent
const base = (projectId: string) => `/api/projects/${enc(projectId)}`

async function request<T>(url: string, fallback: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown; details?: { reason?: unknown } } | null
    const message = typeof body?.error === 'string' && body.error ? body.error : `${fallback}: ${response.status}`
    const reason = typeof body?.details?.reason === 'string' ? body.details.reason : null
    throw new ApiRequestError(message, response.status, reason, body?.details ?? null)
  }
  return (await response.json()) as T
}

export function listProjectParties(projectId: string, signal?: AbortSignal): Promise<ProjectPartiesView> {
  return request(`${base(projectId)}/parties`, 'Failed to load the project parties', { signal })
}

export function addPartyAddress(projectId: string, body: PartyAddressCreateInput): Promise<PartyAddressResultView> {
  return request(`${base(projectId)}/party-addresses`, 'Failed to save who the sender is', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
