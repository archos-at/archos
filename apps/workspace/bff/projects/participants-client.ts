import { collectPages } from '@/lib/api/offset-page'
import { z } from 'zod'
import { PROJECT_STATUSES } from './project-status'
import { projectRecordViewSchema, type ProjectPersonInput, type ProjectRecordView } from './project-record-types'

export const PROJECT_MEMBER_ROLES = ['project-viewer', 'project-contributor', 'project-editor', 'project-admin'] as const
export type ProjectMemberRoleSlug = (typeof PROJECT_MEMBER_ROLES)[number]

const projectBasicsSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  status: z.enum(PROJECT_STATUSES),
})
export type ProjectBasics = z.infer<typeof projectBasicsSchema>

const rosterMemberSchema = z.object({
  organizationMembershipId: z.string().min(1),
  userId: z.string().min(1),
  email: z.string().nullable(),
  profilePictureUrl: z.string().nullable(),
  name: z.string(),
  role: z.enum(PROJECT_MEMBER_ROLES).nullable(),
})
export type RosterMember = z.infer<typeof rosterMemberSchema>

const rosterSchema = z.object({
  members: z.array(rosterMemberSchema),
  viewerUserId: z.string().nullable().catch(null),
})
export type ProjectRoster = z.infer<typeof rosterSchema>
const rosterPageSchema = rosterSchema.extend({ nextCursor: z.string().nullable().catch(null) })

export type ParticipantsFetch = (path: string, init?: RequestInit) => Promise<Response>

const defaultFetch: ParticipantsFetch = (path, init) => fetch(path, init)

export class ParticipantsRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly reason: string | null = null
  ) {
    super(message)
    this.name = 'ParticipantsRequestError'
  }
}

export interface ParticipantsClient {
  project(projectId: string): Promise<ProjectBasics>
  peopleRecord(projectId: string): Promise<ProjectRecordView>
  roster(projectId: string): Promise<ProjectRoster | null>
  setRole(projectId: string, organizationMembershipId: string, role: ProjectMemberRoleSlug | ''): Promise<void>
  savePerson(projectId: string, person: ProjectPersonInput, personId: string | null): Promise<void>
  removePerson(projectId: string, personId: string): Promise<void>
}

const projectPath = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}`

async function request(run: ParticipantsFetch, path: string, method: string, payload?: unknown): Promise<unknown> {
  const init: RequestInit =
    payload === undefined
      ? { method }
      : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }
  const response = await run(path, init)
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const error = (body ?? {}) as { error?: string; details?: { reason?: unknown } }
    const reason = typeof error.details?.reason === 'string' ? error.details.reason : null
    throw new ParticipantsRequestError(response.status, error.error ?? `Request failed with ${response.status}`, reason)
  }
  return body
}

export function createParticipantsClient(fetchImpl: ParticipantsFetch = defaultFetch): ParticipantsClient {
  return {
    async project(projectId) {
      return projectBasicsSchema.parse(await request(fetchImpl, projectPath(projectId), 'GET'))
    },
    async peopleRecord(projectId) {
      return projectRecordViewSchema.parse(await request(fetchImpl, `${projectPath(projectId)}/project-record`, 'GET'))
    },
    async roster(projectId) {
      try {
        let viewerUserId: string | null = null
        const members = await collectPages<RosterMember>(async (cursor) => {
          const query = new URLSearchParams({ scope: 'organization', limit: '200' })
          if (cursor) query.set('cursor', cursor)
          const page = rosterPageSchema.parse(
            await request(fetchImpl, `${projectPath(projectId)}/members?${query}`, 'GET')
          )
          viewerUserId = page.viewerUserId
          return { items: page.members, nextCursor: page.nextCursor }
        })
        return { members, viewerUserId }
      } catch (error) {
        if (error instanceof ParticipantsRequestError && error.status === 403) return null
        throw error
      }
    },
    async setRole(projectId, organizationMembershipId, role) {
      await request(fetchImpl, `${projectPath(projectId)}/members`, 'POST', { organizationMembershipId, roleSlug: role })
    },
    async savePerson(projectId, person, personId) {
      if (personId) {
        await request(fetchImpl, `${projectPath(projectId)}/people/${encodeURIComponent(personId)}`, 'PATCH', person)
        return
      }
      await request(fetchImpl, `${projectPath(projectId)}/people`, 'POST', person)
    },
    async removePerson(projectId, personId) {
      await request(fetchImpl, `${projectPath(projectId)}/people/${encodeURIComponent(personId)}`, 'DELETE')
    },
  }
}
