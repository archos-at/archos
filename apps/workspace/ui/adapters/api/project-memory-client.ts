import type { ProjectMemoryItem, ProjectMemoryKind } from '@/lib/db/schema/project-memory'
import type { MemoryTopicCount } from '@/lib/memory-topics/topic'
import type { ProjectExperienceResult } from '@/lib/project-experience/types'
import { ApiRequestError } from './api-error'

export type ProjectMemoryEntry = Pick<
  ProjectMemoryItem,
  'id' | 'kind' | 'content' | 'status' | 'verification' | 'pinned' | 'provenanceType' | 'evidence'
>

export interface ProjectMemoryPage<Item = ProjectMemoryEntry> {
  items: Item[]
  nextCursor: string | null
  topics?: MemoryTopicCount[]
}

export interface ProjectMemoryUpdate {
  content?: string
  pinned?: boolean
  verification?: 'user_confirmed'
  status?: 'dismissed'
}

interface NoteRef {
  id: string
  scope?: string
}

const jsonHeaders: HeadersInit = { 'Content-Type': 'application/json' }

const memoryPath = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}/memory`

const ORGANIZATION_PATH = '/api/organization/memory'

const noteUrl = (projectId: string, item: NoteRef): string =>
  item.scope === 'organization'
    ? `${ORGANIZATION_PATH}/${encodeURIComponent(item.id)}`
    : `${memoryPath(projectId)}/${encodeURIComponent(item.id)}`

async function refusal(response: Response, what: string): Promise<ApiRequestError> {
  const body = (await response.json().catch(() => null)) as { details?: Record<string, unknown> } | null
  return new ApiRequestError(`Failed to ${what} project memory: ${response.status}`, response.status, null, body?.details ?? null)
}

async function patchJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify(body) })
  if (!response.ok) throw await refusal(response, 'update')
  return (await response.json()) as T
}

export const listProjectMemory = async <Item = ProjectMemoryEntry>(
  projectId: string,
  options: { limit: number; cursor?: string | null },
): Promise<ProjectMemoryPage<Item>> => {
  const query = new URLSearchParams({ limit: String(options.limit) })
  if (options.cursor) query.set('cursor', options.cursor)
  const response = await fetch(`${memoryPath(projectId)}?${query.toString()}`)
  if (!response.ok) throw new ApiRequestError(`Failed to list project memory: ${response.status}`, response.status)
  return (await response.json()) as ProjectMemoryPage<Item>
}

export const updateProjectMemoryItem = <Item = ProjectMemoryEntry>(
  projectId: string,
  item: NoteRef,
  update: ProjectMemoryUpdate,
): Promise<{ item: Item }> => patchJson<{ item: Item }>(noteUrl(projectId, item), update)

export const addProjectMemoryItem = async <Item = ProjectMemoryEntry>(
  projectId: string,
  input: { kind: ProjectMemoryKind; content: string; topic?: string | null },
  scope: 'project' | 'organization' = 'project',
): Promise<{ item: Item }> => {
  const response = await fetch(scope === 'organization' ? ORGANIZATION_PATH : memoryPath(projectId), {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(input),
  })
  if (!response.ok) throw await refusal(response, 'add')
  return (await response.json()) as { item: Item }
}

export const removeProjectMemoryItem = async (projectId: string, item: NoteRef): Promise<void> => {
  const response = await fetch(noteUrl(projectId, item), { method: 'DELETE' })
  if (!response.ok) throw await refusal(response, 'remove')
}

export const renameProjectMemoryTopic = (
  projectId: string,
  input: { from: string | null; to: string | null },
): Promise<{ moved: number }> => patchJson<{ moved: number }>(`${memoryPath(projectId)}/topics`, input)

export const moveProjectMemoryNote = (
  projectId: string,
  item: { id: string; scope: string },
  topic: string | null,
): Promise<{ item: unknown }> => patchJson<{ item: unknown }>(noteUrl(projectId, item), { topic })

export const extractProjectExperience = async (projectId: string): Promise<ProjectExperienceResult> => {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/experience`, { method: 'POST' })
  if (!response.ok) throw new ApiRequestError(`Failed to extract project experience: ${response.status}`, response.status)
  return (await response.json()) as ProjectExperienceResult
}
