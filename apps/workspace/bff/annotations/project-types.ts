import { z } from 'zod'
import { ME } from '@/lib/auth/me'
import { sinceSchema } from '@/lib/day-bound'
import { ANNOTATION_EXPORT_FORMATS, type AnnotationExportFormat } from './export-request'
import { projectIssueViewSchema } from '@/lib/project-issues/wire'
import { annotationViewSchema } from './types'
import { ANNOTATION_ANCHORS, type AnnotationAnchor } from './viewpoint-wire'

export const PROJECT_MARK_STATUSES = ['open', 'proposed', 'all-live'] as const
export type ProjectMarkStatus = (typeof PROJECT_MARK_STATUSES)[number]

export const LISTED_ISSUE_STATUSES = [...PROJECT_MARK_STATUSES, 'closed', 'all'] as const
export type ListedIssueStatus = (typeof LISTED_ISSUE_STATUSES)[number]

export const PROJECT_MARK_DUE = ['overdue', 'soon'] as const
export type ProjectMarkDue = (typeof PROJECT_MARK_DUE)[number]

export const DUE_SOON_DAYS = 7

export const PROJECT_MARK_ORDERS = ['document', 'due'] as const
export type ProjectMarkOrder = (typeof PROJECT_MARK_ORDERS)[number]

export const PROJECT_MARKS_PAGE_SIZE = 50
export const MAX_PROJECT_MARKS_PAGE = 100

const MAX_ASSIGNEE_ID = 200

export const PROJECT_MARKS_CURSOR_MAX_LENGTH = 1200

const filterShape = {
  status: z.enum(PROJECT_MARK_STATUSES).default('open'),
  assignee: z.string().trim().min(1).max(MAX_ASSIGNEE_ID).optional().describe(`Whose issues: \`${ME}\` for the caller, or a user id.`),
  due: z.enum(PROJECT_MARK_DUE).optional().describe(`\`overdue\`, or \`soon\`: due within ${DUE_SOON_DAYS} days.`),
  order: z.enum(PROJECT_MARK_ORDERS).default('document'),
}

export const issueListQuerySchema = z.object({
  ...filterShape,
  anchor: z
    .enum(ANNOTATION_ANCHORS)
    .optional()
    .describe('Only marks set on this: `view` a view of a building model, `page` a page, `passage` words of a text.'),
  projectId: z.guid().optional().describe('One project. Leave it out for every project the person may open and the office’s shared documents.'),
  status: z
    .enum(LISTED_ISSUE_STATUSES)
    .default('open')
    .describe('`open` is the default; `proposed` waits for a person to accept; `all-live` is both; `closed` is the resolved and dismissed ones; `all` is everything.'),
  order: z.enum(PROJECT_MARK_ORDERS).optional().describe('Default: `document` in one project, `due` across projects.'),
  since: sinceSchema('issues created, changed or answered'),
  limit: z.coerce.number().int().min(1).max(MAX_PROJECT_MARKS_PAGE).default(PROJECT_MARKS_PAGE_SIZE),
  cursor: z.string().min(1).max(PROJECT_MARKS_CURSOR_MAX_LENGTH).optional(),
})
export type IssueListQuery = z.output<typeof issueListQuerySchema>

export type ProjectMarksFilters = Partial<{
  status: ListedIssueStatus
  assignee: string
  due: ProjectMarkDue
  order: ProjectMarkOrder
  anchor: AnnotationAnchor
}>

/** What a protocol lists: never the closed ones, whose sheet would be called open points. */
export type ProjectProtocolFilters = Omit<ProjectMarksFilters, 'status'> & { status?: ProjectMarkStatus }

const ofProject = {
  projectName: z.string().nullable().default(null),
}

export const projectMarkViewSchema = annotationViewSchema.extend({
  documentName: z.string(),
  projectId: z.string().nullable().default(null),
  ...ofProject,
})
export type ProjectMarkView = z.infer<typeof projectMarkViewSchema>

const listedProjectIssueSchema = projectIssueViewSchema.extend(ofProject)
export type ListedProjectIssue = z.infer<typeof listedProjectIssueSchema>

const count = z.number().int().min(0)

const alsoWaitingSchema = z.object({ reviews: count, taskRuns: count, otherRequests: count })
export type AlsoWaiting = z.infer<typeof alsoWaitingSchema>

export const projectMarksResponseSchema = z.object({
  marks: z.array(projectMarkViewSchema),
  issues: z.array(listedProjectIssueSchema).default([]),
  nextCursor: z.string().nullable(),
  restricted: z.boolean().optional(),
  total: count.optional(),
  issuesNotListed: count.optional(),
  since: z.string().optional(),
  alsoWaiting: alsoWaitingSchema.optional(),
})
export type ProjectMarksResponse = z.infer<typeof projectMarksResponseSchema>

export const projectProtocolQuerySchema = z.object({
  ...filterShape,
  format: z.enum(ANNOTATION_EXPORT_FORMATS).default('pdf'),
})
export type ProjectProtocolQuery = z.output<typeof projectProtocolQuerySchema>

export const PROJECT_PROTOCOL_MAX_MARKS = 1000

const ISSUES_PATH = '/api/issues'

function filterParams(filters: ProjectMarksFilters): URLSearchParams {
  const query = new URLSearchParams()
  if (filters.status && filters.status !== 'open') query.set('status', filters.status)
  if (filters.assignee) query.set('assignee', filters.assignee)
  if (filters.due) query.set('due', filters.due)
  if (filters.order && filters.order !== 'document') query.set('order', filters.order)
  return query
}

const withQuery = (path: string, query: URLSearchParams) => {
  const text = query.toString()
  return text ? `${path}?${text}` : path
}

export function projectMarksHref(
  projectId: string,
  filters: ProjectMarksFilters = {},
  page: { limit?: number; cursor?: string | null } = {}
): string {
  const query = new URLSearchParams([['projectId', projectId], ...filterParams(filters)])
  if (filters.anchor) query.set('anchor', filters.anchor)
  if (page.limit !== undefined) query.set('limit', String(page.limit))
  if (page.cursor) query.set('cursor', page.cursor)
  return withQuery(ISSUES_PATH, query)
}

export function projectProtocolHref(
  projectId: string,
  filters: ProjectProtocolFilters,
  format: AnnotationExportFormat
): string {
  const query = filterParams(filters)
  query.set('format', format)
  return withQuery(`/api/projects/${encodeURIComponent(projectId)}/annotations/export`, query)
}
