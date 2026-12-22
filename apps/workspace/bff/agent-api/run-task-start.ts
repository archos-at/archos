import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { TASK_RUN_STATUSES, type TaskRunStatus, isActiveTaskRunStatus } from '@/lib/tasks/task-vocabulary'
import type { TaskFields } from './door-task'

export const RUN_POLL_MS = 5_000

const RUN_TASK_ID = /^run-([0-9a-f-]{36})\.([0-9a-f-]{36})$/

const RUN_QUEUED = 'The run is queued.'

const STARTS_RUN: Readonly<Record<string, z.ZodType<{ id: string; status: TaskRunStatus }>>> = {
  'task-run-start': z.object({ run: z.object({ id: z.guid(), status: z.enum(TASK_RUN_STATUSES) }) }).transform(({ run }) => run),
  'task-delegate': z
    .object({ runId: z.guid(), status: z.enum(TASK_RUN_STATUSES) })
    .transform(({ runId, status }) => ({ id: runId, status })),
}

export interface RunPlace {
  projectId: string
  runId: string
}

export const runTaskId = ({ projectId, runId }: RunPlace): string => `run-${projectId}.${runId}`

export function runOfTask(taskId: string): RunPlace | null {
  const [, projectId, runId] = RUN_TASK_ID.exec(taskId) ?? []
  return projectId && runId ? { projectId, runId } : null
}

export function startedRunTask(operation: string, projectId: unknown, body: unknown): CallToolResult | null {
  const started = STARTS_RUN[operation]?.safeParse(body)
  if (!started?.success || typeof projectId !== 'string') return null
  const { id, status } = started.data
  if (!isActiveTaskRunStatus(status)) return null
  const taskId = runTaskId({ projectId, runId: id })
  if (!runOfTask(taskId)) return null
  const now = new Date().toISOString()
  const task: TaskFields = {
    taskId,
    status: 'working',
    statusMessage: RUN_QUEUED,
    createdAt: now,
    lastUpdatedAt: now,
    ttlMs: null,
    pollIntervalMs: RUN_POLL_MS,
  }
  return { resultType: 'task', ...task } as unknown as CallToolResult
}
