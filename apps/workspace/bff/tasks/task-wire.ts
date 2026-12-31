import { z } from 'zod'
import { sinceSchema } from '@/lib/day-bound'
import { DOCUMENT_LIST_CURSOR_MAX_LENGTH } from '@/lib/documents/list-cursor'
import type { RunApproval, RunStatus } from '@/lib/runs/run-ledger-types'
import {
  TASK_KINDS,
  TASK_RUN_STATUSES,
  type TaskKind,
  type TaskReview,
  type TaskRunStatus,
  type TaskRunTrigger,
} from './task-vocabulary'
import type { TaskBriefView } from './brief'
import type { GroundingSnapshotView, TaskGroundingView } from './grounding'

export const TASK_PAGE_DEFAULT_LIMIT = 50
export const TASK_PAGE_MAX_LIMIT = 200

const limitParam = z.coerce
  .number()
  .int()
  .min(1)
  .max(TASK_PAGE_MAX_LIMIT)
  .default(TASK_PAGE_DEFAULT_LIMIT)

const cursorParam = z.string().min(1).max(DOCUMENT_LIST_CURSOR_MAX_LENGTH).optional()

export const taskListQuerySchema = z.object({ limit: limitParam, cursor: cursorParam })
export type TaskListQuery = z.infer<typeof taskListQuerySchema>

export const TASK_RUN_REVIEW_FILTERS = ['none', 'accepted', 'rejected'] as const
export type TaskRunReviewFilter = (typeof TASK_RUN_REVIEW_FILTERS)[number]

export const taskRunListQuerySchema = z.object({
  limit: limitParam,
  cursor: cursorParam,
  taskId: z.guid().optional(),
  kind: z.enum(TASK_KINDS).optional(),
  status: z.enum(TASK_RUN_STATUSES).optional(),
  review: z.enum(TASK_RUN_REVIEW_FILTERS).optional(),
  since: sinceSchema('runs started'),
})
export type TaskRunListQuery = z.infer<typeof taskRunListQuerySchema>

export const runViewQuerySchema = z.object({
  include: z.enum(['stream', 'times']).optional().describe('`times` adds `createdAt` and `updatedAt`; `stream` is for the browser only.'),
})
export type RunViewQuery = z.infer<typeof runViewQuerySchema>

export const RUN_REPORT_MAX_CHARS = 20_000

export interface TaskTemplateLink {
  id: string
  name: string
  source: 'builtin' | 'office'
  follows: boolean
}

export interface TaskView {
  id: string
  projectId: string
  name: string
  prompt: string
  skillName: string | null
  output: 'chat'
  dataSources: string[] | null
  grounding: TaskGroundingView | null
  brief?: TaskBriefView | null
  pinnedAt: string | null
  templateId: string | null
  template: TaskTemplateLink | null
  enabled: boolean
  scheduleCron: string | null
  scheduleTimezone: string
  dueAt: string | null
  nextRunAt: string | null
  lastRunAt: string | null
  lastRun?: TaskRunView | null
  /** Sent only where the last run kept no basis: the newest run that did. */
  lastGroundedRun?: TaskRunView | null
  createdBy: string
  /** They left the office or the project, so it no longer runs. */
  ownerGone?: true
  createdAt: string
  updatedAt: string
}

export interface TaskRunSummary {
  status: RunStatus
  rounds: number
  docs: number
}


export type { RunApproval }

export interface TaskRunView {
  id: string
  taskId: string | null
  kind: TaskKind
  title: string
  goal: string | null
  status: TaskRunStatus
  review: TaskReview | null
  reviewReason: string | null
  filedDocumentId: string | null
  approval?: RunApproval | null
  conversationId: string | null
  runMessageId: string | null
  trigger: TaskRunTrigger
  requesterUserId: string
  requesterName: string | null
  createdAt: string
  finishedAt: string | null
  error: string | null
  grounding?: GroundingSnapshotView | null
  runSummary?: TaskRunSummary | null
}

export interface TaskPage {
  tasks: TaskView[]
  nextCursor: string | null
}

export interface TaskRunPage {
  runs: TaskRunView[]
  nextCursor: string | null
  since?: string
}
