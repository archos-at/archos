import type { TaskPage, TaskRunPage, TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import type { TaskKind, TaskReview } from '@/lib/tasks/task-vocabulary'
import type { TaskBriefInput } from '@/lib/tasks/brief'
import type { RerunMode, TaskGrounding } from '@/lib/tasks/grounding'
import type { EditTemplateInput, SaveAsTemplateInput, TaskTemplatePage, TaskTemplateView } from '@/lib/task-templates/wire'
import { ApiRequestError } from './api-error'

export type Job = TaskView

export type JobRun = TaskRunView

export const TASK_LIST_PAGE = 200

export interface CreateJobInput {
  name: string
  prompt: string
  skillName?: string | null
  dataSources?: string[] | null
  grounding?: TaskGrounding | null
  templateId?: string | null
  brief?: TaskBriefInput | null
  enabled?: boolean
  scheduleCron?: string | null
  scheduleTimezone?: string
  dueAt?: string | null
}

export type UpdateJobInput = Partial<CreateJobInput> & { followTemplate?: true }

export interface ListJobRunsParams {
  limit?: number
  cursor?: string
}

export interface ListProjectRunsParams {
  limit: number
  kind?: TaskKind
}

export class JobApiError extends ApiRequestError {
  readonly code: string | null
  readonly serverMessage: string | null

  constructor(message: string, status: number, code: string | null, serverMessage: string | null, details: Readonly<Record<string, unknown>> | null = null) {
    super(message, status, null, details)
    this.name = 'JobApiError'
    this.code = code
    this.serverMessage = serverMessage
  }
}

const jobsBase = (projectId: string): string =>
  `/api/projects/${encodeURIComponent(projectId)}/tasks`

const runsBase = (projectId: string): string =>
  `/api/projects/${encodeURIComponent(projectId)}/runs`

const parseErrorEnvelope = async (
  response: Response,
): Promise<{ message: string | null; code: string | null; details?: Readonly<Record<string, unknown>> | null }> => {
  const text = await response.text().catch(() => '')
  if (!text) return { message: null, code: null }
  try {
    const parsed = JSON.parse(text) as { error?: unknown; code?: unknown; details?: Readonly<Record<string, unknown>> }
    const message = typeof parsed.error === 'string' ? parsed.error : null
    const code = typeof parsed.code === 'string' ? parsed.code : null
    return { message, code: code ?? null, details: parsed.details }
  } catch {
    return { message: text, code: null }
  }
}

const throwJobApiError = async (response: Response, context: string): Promise<never> => {
  const { message, code, details } = await parseErrorEnvelope(response)
  throw new JobApiError(
    `${context}: ${response.status}${message ? ` - ${message}` : ''}`,
    response.status,
    code,
    message,
    details,
  )
}

const jsonHeaders: HeadersInit = { 'Content-Type': 'application/json' }

export const listJobs = async (projectId: string): Promise<Job[]> => {
  const response = await fetch(`${jobsBase(projectId)}?limit=${TASK_LIST_PAGE}`, { headers: jsonHeaders })
  if (!response.ok) await throwJobApiError(response, 'Failed to list tasks')
  const data = (await response.json()) as Partial<TaskPage>
  return data.tasks ?? []
}

export const getJob = async (projectId: string, jobId: string): Promise<Job> => {
  const response = await fetch(`${jobsBase(projectId)}/${encodeURIComponent(jobId)}`, { headers: jsonHeaders })
  if (!response.ok) await throwJobApiError(response, 'Failed to read the task')
  return (await response.json()) as Job
}

export interface ReviewConfirmations {
  release?: boolean
  intoProjectFiles?: boolean
}

export const reviewRun = async (projectId: string, runId: string, decision: TaskReview, confirmed: ReviewConfirmations = {}): Promise<JobRun> => {
  const response = await fetch(`${runsBase(projectId)}/${encodeURIComponent(runId)}/review`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ decision, ...confirmed }),
  })
  if (!response.ok) await throwJobApiError(response, 'Failed to review the run')
  return ((await response.json()) as { run: JobRun }).run
}

export const createJob = async (projectId: string, input: CreateJobInput): Promise<Job> => {
  const response = await fetch(jobsBase(projectId), {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(input),
  })
  if (!response.ok) await throwJobApiError(response, 'Failed to create task')
  const parsed = (await response.json()) as { task: Job }
  return parsed.task
}

export const updateJob = async (
  projectId: string,
  jobId: string,
  input: UpdateJobInput,
): Promise<Job> => {
  const response = await fetch(`${jobsBase(projectId)}/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify(input),
  })
  if (!response.ok) await throwJobApiError(response, 'Failed to update job')
  return (await response.json()) as Job
}

export const deleteJob = async (projectId: string, jobId: string): Promise<void> => {
  const response = await fetch(`${jobsBase(projectId)}/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    headers: jsonHeaders,
    keepalive: true,
  })
  if (!response.ok) await throwJobApiError(response, 'Failed to delete job')
}

export interface RunJobOptions {
  mode?: RerunMode
  fromRunId?: string
}

export const runJob = async (
  projectId: string,
  jobId: string,
  options: RunJobOptions = {},
): Promise<JobRun> => {
  const response = await fetch(`${jobsBase(projectId)}/${encodeURIComponent(jobId)}/run`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ mode: options.mode ?? 'latest', ...(options.fromRunId ? { fromRunId: options.fromRunId } : {}) }),
  })
  if (!response.ok) await throwJobApiError(response, 'Failed to run task')
  const parsed = (await response.json()) as { run: JobRun }
  return parsed.run
}

export const stopRun = async (projectId: string, runId: string): Promise<void> => {
  const response = await fetch(`${runsBase(projectId)}/${encodeURIComponent(runId)}/cancel`, { method: 'POST', headers: jsonHeaders })
  const alreadyEnded = response.status === 409
  if (!response.ok && !alreadyEnded) await throwJobApiError(response, 'Failed to stop the run')
}

export const listJobRuns = async (
  projectId: string,
  jobId: string,
  params: ListJobRunsParams = {},
): Promise<Pick<TaskRunPage, 'runs' | 'nextCursor'>> => {
  const search = new URLSearchParams({ taskId: jobId })
  if (params.cursor) search.set('cursor', params.cursor)
  if (params.limit !== undefined) search.set('limit', String(params.limit))
  const response = await fetch(`${runsBase(projectId)}?${search.toString()}`, { headers: jsonHeaders })
  if (!response.ok) await throwJobApiError(response, 'Failed to list task runs')
  const data = (await response.json()) as Partial<TaskRunPage>
  return { runs: data.runs ?? [], nextCursor: data.nextCursor ?? null }
}

export const listProjectRuns = async (
  projectId: string,
  params: ListProjectRunsParams,
): Promise<JobRun[]> => {
  const search = new URLSearchParams({ limit: String(params.limit) })
  if (params.kind) search.set('kind', params.kind)
  const response = await fetch(`${runsBase(projectId)}?${search.toString()}`)
  if (!response.ok) await throwJobApiError(response, 'Failed to list project runs')
  const data = (await response.json()) as Partial<TaskRunPage>
  return data.runs ?? []
}

export const setJobPinned = async (projectId: string, jobId: string, pinned: boolean): Promise<Job> => {
  const response = await fetch(`${jobsBase(projectId)}/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ pinned }),
  })
  if (!response.ok) await throwJobApiError(response, 'Failed to pin task')
  return (await response.json()) as Job
}

export const saveJobAsTemplate = async (
  projectId: string,
  jobId: string,
  input: SaveAsTemplateInput = {},
): Promise<TaskTemplateView> => {
  const response = await fetch(`${jobsBase(projectId)}/${encodeURIComponent(jobId)}/template`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(input),
  })
  if (!response.ok) await throwJobApiError(response, 'Failed to save the task as a template')
  const parsed = (await response.json()) as { template: TaskTemplateView }
  return parsed.template
}

export const listTaskTemplates = async (projectId: string): Promise<TaskTemplateView[]> => {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/task-templates`, {
    headers: jsonHeaders,
  })
  if (!response.ok) await throwJobApiError(response, 'Failed to list task templates')
  const data = (await response.json()) as Partial<TaskTemplatePage>
  return data.templates ?? []
}

const templateUrl = (projectId: string, templateId: string): string =>
  `/api/projects/${encodeURIComponent(projectId)}/task-templates/${encodeURIComponent(templateId)}`

export const editTaskTemplate = async (
  projectId: string,
  templateId: string,
  input: EditTemplateInput,
): Promise<TaskTemplateView> => {
  const response = await fetch(templateUrl(projectId, templateId), {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify(input),
  })
  if (!response.ok) await throwJobApiError(response, 'Failed to edit the template')
  const parsed = (await response.json()) as { template: TaskTemplateView }
  return parsed.template
}

export const deleteTaskTemplate = async (projectId: string, templateId: string): Promise<void> => {
  const response = await fetch(templateUrl(projectId, templateId), { method: 'DELETE', headers: jsonHeaders })
  if (!response.ok) await throwJobApiError(response, 'Failed to delete the template')
}
