import { z } from 'zod'
import { calendarDaySchema } from '@/lib/calendar-day'
import { MAX_ISSUE_BODY, PROJECT_ISSUE_STATUSES } from './vocabulary'

export { ISSUE_REFUSAL, MAX_ISSUE_BODY, MAX_OPEN_PROJECT_ISSUES, PROJECT_ISSUE_STATUSES, sameIssueText, type ProjectIssueStatus } from './vocabulary'

const body = z.string().trim().min(1).max(MAX_ISSUE_BODY)
const assignee = z.string().trim().min(1).max(128).nullable()

export const createProjectIssueSchema = z
  .object({
    conversationId: z.string().min(1).max(128).describe('The project chat the answer is in, from conversation-get `view: list`.'),
    messageId: z.guid().describe('The answer, from conversation-get `view: messages`.'),
    body: body.optional().describe('What has to be settled, in the person’s words. Omit for the answer’s first paragraph.'),
    assigneeUserId: assignee.optional().describe('Who is to settle it: `me`, or a user id from people-list `of: issue-assignees`.'),
    dueOn: calendarDaySchema.nullable().optional().describe('By when, as YYYY-MM-DD.'),
    again: z.boolean().optional().describe('True to hand over the same text of the same answer once more, after the person said so.'),
  })
  .strict()
export type CreateProjectIssueRequest = z.infer<typeof createProjectIssueSchema>

export const updateProjectIssueSchema = z
  .object({
    body: body.optional().describe('The new text.'),
    assigneeUserId: assignee.optional().describe('Who is to settle it: `me`, or a user id from people-list `of: issue-assignees`; null for nobody.'),
    dueOn: calendarDaySchema.nullable().optional().describe('By when, as YYYY-MM-DD; null for no date.'),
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

export const createIssueReplySchema = z.object({ body: body.describe('The reply, in the person’s words.') }).strict()
export type CreateIssueReplyRequest = z.infer<typeof createIssueReplySchema>

export const issueReplySchema = z.object({
  id: z.string(),
  body: z.string(),
  createdBy: z.string(),
  createdByName: z.string().nullable(),
  byAgent: z.boolean(),
  createdAt: z.string(),
})
export type IssueReplyView = z.infer<typeof issueReplySchema>

export const issueOfAnswerSchema = projectIssueViewSchema.extend({
  /** The answer of the chat this point was handed over from. */
  messageId: z.string(),
})
export type IssueOfAnswer = z.infer<typeof issueOfAnswerSchema>

export const handedAnswerSchema = z.object({
  content: z.string(),
  answeredAt: z.string(),
  metadata: z.record(z.string(), z.unknown()),
})
export type HandedAnswer = z.infer<typeof handedAnswerSchema>

export const projectIssueDetailSchema = z.object({
  issue: projectIssueViewSchema,
  canChange: z.boolean(),
  replies: z.array(issueReplySchema),
  answer: handedAnswerSchema.nullable(),
  /** True when the answer cites a file in a folder this reader may not open. */
  answerWithheld: z.boolean(),
  /** Where the answer stands in its chat, only for a reader who may open that chat. */
  chat: z.object({ conversationId: z.string(), messageId: z.string() }).nullable(),
})
export type ProjectIssueDetail = z.infer<typeof projectIssueDetailSchema>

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
