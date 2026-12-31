import { briefOf } from '@/features/jobs'
import type { TaskBrief } from '@/lib/tasks/brief'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'

export const TASK_CREATE_OPERATION = 'task-create'
export const TASK_UPDATE_OPERATION = 'task-update'

export const TASK_PROPOSAL_ROWS = ['task', 'start', 'basis', 'output', 'rules', 'criteria', 'approval', 'scope'] as const
export type TaskProposalRow = (typeof TASK_PROPOSAL_ROWS)[number]

export interface ProposedTask {
  name: string
  prompt: string
  scheduleCron: string | null
  scheduleTimezone: string
  dueAt: string | null
  basis: string[]
  brief: TaskBrief | null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null)
const texts = (value: unknown, key: string): string[] =>
  Array.isArray(value) ? value.flatMap((entry) => (isRecord(entry) ? (text(entry[key]) ?? []) : [])) : []

const basisOf = (grounding: unknown): string[] =>
  isRecord(grounding) ? [...texts(grounding.documents, 'name'), ...texts(grounding.guidelines, 'label')] : []

const taskOf = (fields: Record<string, unknown>, timezone: string): ProposedTask => ({
  name: text(fields.name) ?? '',
  prompt: text(fields.prompt) ?? '',
  scheduleCron: text(fields.scheduleCron),
  scheduleTimezone: text(fields.scheduleTimezone) ?? timezone,
  dueAt: text(fields.dueAt),
  basis: basisOf(fields.grounding),
  brief: briefOf(fields.brief),
})

export const paramOf = (input: Record<string, unknown>, name: string): string | null =>
  isRecord(input.params) ? text(input.params[name]) : null

const bodyOf = (input: Record<string, unknown>): Record<string, unknown> => (isRecord(input.body) ? input.body : {})

/** The task as it would be: what the proposal sets, over what the task already says. */
export function proposedTask(input: Record<string, unknown>, before: TaskView | null, timezone: string): ProposedTask {
  const body = bodyOf(input)
  const moved = text(body.scheduleCron) ? { dueAt: null } : text(body.dueAt) ? { scheduleCron: null } : {}
  const zone = text(body.scheduleCron) && !before?.scheduleCron ? { scheduleTimezone: timezone } : {}
  return taskOf({ ...(before ?? {}), ...moved, ...zone, ...body }, timezone)
}

const said = (task: ProposedTask): Record<TaskProposalRow, unknown> => ({
  task: task.prompt,
  start: [task.scheduleCron, task.scheduleCron && task.scheduleTimezone, task.dueAt],
  basis: [task.basis, task.brief?.missing ?? []],
  output: task.brief?.output ?? null,
  rules: task.brief?.rules ?? [],
  criteria: task.brief?.criteria ?? [],
  approval: [task.brief?.approverUserId ?? null, task.brief?.folder ?? null],
  scope: task.brief?.scope ?? null,
})

export function changedRows(before: TaskView | null, after: ProposedTask): ReadonlySet<TaskProposalRow> {
  if (!before) return new Set()
  const was = said(taskOf({ ...before }, after.scheduleTimezone))
  const is = said(after)
  return new Set(TASK_PROPOSAL_ROWS.filter((row) => JSON.stringify(was[row]) !== JSON.stringify(is[row])))
}

export interface CreatedTask {
  taskId: string
  run: Pick<TaskRunView, 'id' | 'conversationId' | 'runMessageId'> | null
  /** The run was asked for, and never got under way. */
  notStarted: boolean
}

export function createdTaskOf(answer: unknown): CreatedTask | null {
  if (!isRecord(answer) || !isRecord(answer.task)) return null
  const taskId = text(answer.task.id)
  if (!taskId) return null
  const run = isRecord(answer.run) ? answer.run : null
  const runId = run && text(run.id)
  return {
    taskId,
    run: run && runId ? { id: runId, conversationId: text(run.conversationId), runMessageId: text(run.runMessageId) } : null,
    notStarted: run?.status === 'skipped' || run?.status === 'error',
  }
}
