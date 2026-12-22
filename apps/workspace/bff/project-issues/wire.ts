import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'

export const PROJECT_ISSUE_STATUSES = ['open', 'resolved', 'dismissed'] as const
export type ProjectIssueStatus = (typeof PROJECT_ISSUE_STATUSES)[number]

export const MAX_ISSUE_BODY = 2000
export const MAX_OPEN_PROJECT_ISSUES = 200

export const ISSUE_REFUSAL = {
  notForTheProject: 'answer-not-for-the-project',
  assigneeCannotAnswer: 'assignee-cannot-answer',
  moved: 'issue-moved-on',
  readsOnly: 'chat-read-only',
  tooMany: 'too-many-open',
  noText: 'no-text',
} as const

const calendarDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'not a calendar day')

const body = z.string().trim().min(1).max(MAX_ISSUE_BODY)
const assignee = z.string().trim().min(1).max(128).nullable()

export const createProjectIssueSchema = z
  .object({
    conversationId: z.string().min(1).max(128).describe('The project chat the answer is in, from conversation-get `view: list`.'),
    messageId: z.guid().describe('The answer, from conversation-get `view: messages`.'),
    body: body.optional().describe('What has to be settled, in the person’s words. Omit for the answer’s first paragraph.'),
    assigneeUserId: assignee.optional().describe('Who is to settle it, from people-list `of: issue-assignees`.'),
    dueOn: calendarDay.nullable().optional().describe('By when, as YYYY-MM-DD.'),
  })
  .strict()
export type CreateProjectIssueRequest = z.infer<typeof createProjectIssueSchema>

export const updateProjectIssueSchema = z
  .object({
    body: body.optional().describe('The new text.'),
    assigneeUserId: assignee.optional().describe('Who is to settle it, from people-list `of: issue-assignees`; null for nobody.'),
    dueOn: calendarDay.nullable().optional().describe('By when, as YYYY-MM-DD; null for no date.'),
    status: z.enum(PROJECT_ISSUE_STATUSES).optional().describe('`resolved` once settled, `dismissed` when it needs nothing, `open` to reopen.'),
    expectedStatus: z.enum(PROJECT_ISSUE_STATUSES).optional().describe('The status last read; another one now is refused (409).'),
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== 'expectedStatus'), 'Send what to change.')
export type UpdateProjectIssueRequest = z.infer<typeof updateProjectIssueSchema>

export const projectIssueViewSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  number: z.number(),
  body: z.string(),
  status: z.enum(PROJECT_ISSUE_STATUSES),
  assigneeUserId: z.string().nullable(),
  assigneeName: z.string().nullable(),
  dueOn: z.string().nullable(),
  createdBy: z.string(),
  createdByName: z.string().nullable(),
  createdAt: z.string(),
  closedByName: z.string().nullable(),
  closedAt: z.string().nullable(),
})
export type ProjectIssueView = z.infer<typeof projectIssueViewSchema>

export const handedAnswerSchema = z.object({
  content: z.string(),
  answeredAt: z.string(),
  metadata: z.record(z.string(), z.unknown()),
})
export type HandedAnswer = z.infer<typeof handedAnswerSchema>

export const projectIssueDetailSchema = z.object({
  issue: projectIssueViewSchema,
  canChange: z.boolean(),
  answer: handedAnswerSchema.nullable(),
  /** True when the answer cites a file in a folder this reader may not open. */
  answerWithheld: z.boolean(),
  /** Where the answer stands in its chat, only for a reader who may open that chat. */
  chat: z.object({ conversationId: z.string(), messageId: z.string() }).nullable(),
})
export type ProjectIssueDetail = z.infer<typeof projectIssueDetailSchema>

export const issueAssigneesQuerySchema = z.object(pageQueryShape)

export const issueAssigneeSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  you: z.boolean(),
})
export type IssueAssignee = z.infer<typeof issueAssigneeSchema>

export const ISSUE_PARAM = 'issue'

export const projectIssueHref = (projectId: string, issueId: string): string =>
  `/app/projects/${encodeURIComponent(projectId)}/files/open-points?${ISSUE_PARAM}=${encodeURIComponent(issueId)}`
