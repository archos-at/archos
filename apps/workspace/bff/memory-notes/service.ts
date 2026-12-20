import 'server-only'
import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { personalNoteOfAgent } from '@/lib/personal-memory/agent-note'
import { createPersonalMemoryItem, type NewPersonalNote } from '@/lib/personal-memory/service'
import { createPersonalMemorySchema } from '@/lib/personal-memory/wire'
import {
  addAgentOrganizationMemoryItem,
  addAgentProjectMemoryItem,
  agentOrganizationMemorySchema,
  agentProjectMemorySchema,
} from '@/lib/projects/agent-memory'
import { createOrgMemorySchema } from '@/lib/organizations/organization-wire'
import { toMemoryWireItem, createMemorySchema } from '@/lib/projects/project-memory-wire'
import { addProjectMemoryItem, createOrganizationMemoryItem } from '@/lib/projects/service'
import { type MemoryScope, memoryNoteBodySchema } from './wire'

export interface WrittenNote {
  readonly body: Record<string, unknown>
  readonly status: 200 | 201
}

export interface NoteRequest {
  readonly scope: MemoryScope
  readonly projectId?: string
  readonly rest: Record<string, unknown>
}

function parsed<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value)
  if (!result.success) throw new BadRequestError('Invalid request body', result.error.issues)
  return result.data
}

export function noteRequestOf(raw: unknown): NoteRequest {
  const { scope, projectId, ...rest } = parsed(z.looseObject({}), raw) as Record<string, unknown>
  parsed(memoryNoteBodySchema, { scope, projectId, ...pickNoteFields(rest) })
  return { scope: scope as MemoryScope, ...(typeof projectId === 'string' ? { projectId } : {}), rest }
}

const NOTE_FIELDS = ['kind', 'content', 'confidence', 'pinned', 'topic', 'supersedesContent'] as const

function pickNoteFields(rest: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(NOTE_FIELDS.filter((key) => key in rest).map((key) => [key, rest[key]]))
}

async function personal(session: AuthorizedSession, rest: Record<string, unknown>, agent: boolean): Promise<WrittenNote> {
  const owner = { organizationId: session.organizationId, userId: session.userId }
  const note: NewPersonalNote = agent
    ? await personalNoteOfAgent(rest, session.organizationId)
    : { ...parsed(createPersonalMemorySchema, rest), provenanceType: 'user' }
  const { item, created } = await createPersonalMemoryItem(owner, note)
  return { body: { item, created }, status: created ? 201 : 200 }
}

async function project(session: AuthorizedSession, projectId: string, rest: Record<string, unknown>, agent: boolean): Promise<WrittenNote> {
  if (agent) {
    const { item, supersededId, created } = await addAgentProjectMemoryItem(session, projectId, parsed(agentProjectMemorySchema, rest))
    return { body: { item: toMemoryWireItem(item), supersededId, created }, status: 201 }
  }
  const item = await addProjectMemoryItem(session, projectId, parsed(createMemorySchema, rest))
  return { body: { item: toMemoryWireItem(item) }, status: 201 }
}

async function organization(session: AuthorizedSession, rest: Record<string, unknown>, agent: boolean): Promise<WrittenNote> {
  if (agent) {
    const { item, supersededId, created } = await addAgentOrganizationMemoryItem(session, parsed(agentOrganizationMemorySchema, rest))
    return { body: { item: toMemoryWireItem(item), supersededId, created }, status: 201 }
  }
  const item = await createOrganizationMemoryItem(session, parsed(createOrgMemorySchema, rest))
  return { body: { item: toMemoryWireItem(item) }, status: 201 }
}

export async function writeMemoryNote(session: AuthorizedSession, request: NoteRequest, agent: boolean): Promise<WrittenNote> {
  if (request.scope === 'personal') return personal(session, request.rest, agent)
  if (request.scope === 'organization') return organization(session, request.rest, agent)
  return project(session, request.projectId as string, request.rest, agent)
}
