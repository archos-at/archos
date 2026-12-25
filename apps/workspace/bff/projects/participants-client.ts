import { collectPages } from '@/lib/api/offset-page'
import { json, request, RequestError, type JsonFetch } from '@/lib/api/json-client'
import { z } from 'zod'
import { isMonth, type Month } from './month'
import { PROJECT_STATUSES } from './project-status'
import type { ProjectPersonInput, ProjectRecordView } from './project-record-types'

export const PROJECT_MEMBER_ROLES = ['project-viewer', 'project-contributor', 'project-editor', 'project-admin'] as const
export type ProjectMemberRoleSlug = (typeof PROJECT_MEMBER_ROLES)[number]

const month = z.custom<Month>((value) => typeof value === 'string' && isMonth(value), 'A month, YYYY-MM.')

const projectBasicsSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  status: z.enum(PROJECT_STATUSES),
})
export type ProjectBasics = z.infer<typeof projectBasicsSchema>

const personViewSchema = z.object({
  id: z.string().nullable(),
  kind: z.enum(['member', 'former', 'added']),
  userId: z.string().nullable(),
  name: z.string(),
  function: z.string().nullable(),
  company: z.string().nullable(),
  startedOn: month.nullable(),
  endedOn: month.nullable(),
})

const peopleRecordSchema = z.object({
  address: z.string().nullable(),
  startedOn: month.nullable(),
  startedOnIsDefault: z.boolean(),
  endedOn: month.nullable(),
  people: z.array(personViewSchema),
  rosterKnown: z.boolean(),
  canEdit: z.boolean(),
  canErase: z.boolean(),
}) satisfies z.ZodType<ProjectRecordView>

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

const defaultFetch: JsonFetch = (path, init) => fetch(path, init)

export interface ParticipantsClient {
  project(projectId: string): Promise<ProjectBasics>
  peopleRecord(projectId: string): Promise<ProjectRecordView>
  roster(projectId: string): Promise<ProjectRoster | null>
  setRole(projectId: string, organizationMembershipId: string, role: ProjectMemberRoleSlug | ''): Promise<void>
  savePerson(projectId: string, person: ProjectPersonInput, personId: string | null): Promise<void>
  removePerson(projectId: string, personId: string): Promise<void>
}

const projectPath = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}`

const nothing = () => undefined

export function createParticipantsClient(fetchImpl: JsonFetch = defaultFetch): ParticipantsClient {
  return {
    project: (projectId) => request(fetchImpl, projectPath(projectId), { method: 'GET' }, (value) => projectBasicsSchema.parse(value)),
    peopleRecord: (projectId) =>
      request(fetchImpl, `${projectPath(projectId)}/project-record`, { method: 'GET' }, (value) => peopleRecordSchema.parse(value)),
    async roster(projectId) {
      try {
        let viewerUserId: string | null = null
        const members = await collectPages<RosterMember>(async (cursor) => {
          const query = new URLSearchParams({ scope: 'organization', limit: '200' })
          if (cursor) query.set('cursor', cursor)
          const page = await request(fetchImpl, `${projectPath(projectId)}/members?${query}`, { method: 'GET' }, (value) =>
            rosterPageSchema.parse(value)
          )
          viewerUserId = page.viewerUserId
          return { items: page.members, nextCursor: page.nextCursor }
        })
        return { members, viewerUserId }
      } catch (error) {
        if (error instanceof RequestError && error.status === 403) return null
        throw error
      }
    },
    setRole: (projectId, organizationMembershipId, role) =>
      request(fetchImpl, `${projectPath(projectId)}/members`, json('POST', { organizationMembershipId, roleSlug: role }), nothing),
    savePerson: (projectId, person, personId) =>
      personId
        ? request(fetchImpl, `${projectPath(projectId)}/people/${encodeURIComponent(personId)}`, json('PATCH', person), nothing)
        : request(fetchImpl, `${projectPath(projectId)}/people`, json('POST', person), nothing),
    removePerson: (projectId, personId) =>
      request(fetchImpl, `${projectPath(projectId)}/people/${encodeURIComponent(personId)}`, { method: 'DELETE' }, nothing),
  }
}
