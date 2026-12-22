import { z } from 'zod'
import { collectPages, MAX_PAGE_LIMIT } from '@/lib/api/offset-page'
import { request, type AnnotationFetch } from '@/lib/annotations/client'
import {
  issueAssigneeSchema,
  projectIssueDetailSchema,
  projectIssueViewSchema,
  type CreateProjectIssueRequest,
  type IssueAssignee,
  type ProjectIssueDetail,
  type ProjectIssueView,
  type UpdateProjectIssueRequest,
} from './wire'

const run: AnnotationFetch = (path, init) => fetch(path, init)
const issuesPath = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/issues`
const issuePath = (projectId: string, issueId: string) => `${issuesPath(projectId)}/${encodeURIComponent(issueId)}`
const sending = (method: 'POST' | 'PATCH', body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
const written = (value: unknown): ProjectIssueView => z.object({ issue: projectIssueViewSchema }).parse(value).issue

export const createProjectIssue = (projectId: string, input: CreateProjectIssueRequest): Promise<ProjectIssueView> =>
  request(run, issuesPath(projectId), sending('POST', input), written)

export const updateProjectIssue = (projectId: string, issueId: string, input: UpdateProjectIssueRequest): Promise<ProjectIssueView> =>
  request(run, issuePath(projectId, issueId), sending('PATCH', input), written)

export const readProjectIssue = (projectId: string, issueId: string): Promise<ProjectIssueDetail> =>
  request(run, issuePath(projectId, issueId), { method: 'GET' }, (value) => projectIssueDetailSchema.parse(value))

const assigneesPage = z.object({ people: z.array(issueAssigneeSchema), nextCursor: z.string().nullable() })

export const listIssueAssignees = (projectId: string): Promise<IssueAssignee[]> =>
  collectPages((cursor) =>
    request(run, `${issuesPath(projectId)}/assignees?limit=${MAX_PAGE_LIMIT}${cursor ? `&cursor=${cursor}` : ''}`, { method: 'GET' }, (value) => {
      const { people: items, nextCursor } = assigneesPage.parse(value)
      return { items, nextCursor }
    })
  )
