import { z } from 'zod'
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

export const listIssueAssignees = (projectId: string): Promise<IssueAssignee[]> =>
  request(run, `${issuesPath(projectId)}/assignees`, { method: 'GET' }, (value) => z.object({ people: z.array(issueAssigneeSchema) }).parse(value).people)
