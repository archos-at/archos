import { z } from 'zod'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { createJobSchema, patchJobSchema } from '@/lib/jobs/types'
import { planDocumentSchema } from '@/lib/runs/plan-documents'
import {
  RUN_REPORT_MAX_CHARS,
  runViewQuerySchema,
  TASK_PAGE_MAX_LIMIT,
  taskListQuerySchema,
  taskRunListQuerySchema,
} from '@/lib/tasks/task-wire'
import { reviewTaskSchema } from '@/lib/tasks/types'
import { delegateTaskRequestSchema } from '@/lib/tasks/wire'
import { editTemplateSchema, saveAsTemplateSchema, TEMPLATE_PAGE_MAX_LIMIT, templateListQuerySchema } from '@/lib/task-templates/wire'
import type { AgentOperation } from '../operation'
import { PRODUCT_NAME } from '@/lib/brand'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })

const taskParams = projectParams.extend({
  taskId: z.string().describe('The task id, from task-get `view: list`.'),
})

const templateParams = projectParams.extend({
  templateId: z.string().describe('The office task template id, from task-get `view: templates`.'),
})

const runParams = projectParams.extend({
  runId: z.string().describe('The task run id, from task-get `view: runs`.'),
})

export const tasksOperations = [
  {
    name: 'task-list',
    domain: 'tasks',
    summary: 'List a project’s tasks',
    description:
      'A project’s tasks, newest first: scheduled, one-shot or manual prompts ' + PRODUCT_NAME + ' runs, with schedule and ' +
      `next run. Answers \`{ tasks, nextCursor }\`, at most ${TASK_PAGE_MAX_LIMIT} a page; pass \`nextCursor\` as ` +
      '`cursor` for the next.',
    method: 'GET',
    path: '/api/projects/[id]/tasks',
    params: projectParams,
    query: taskListQuerySchema,
    load: () => import('@/app/api/projects/[id]/tasks/route'),
  },
  {
    name: 'task-get',
    domain: 'tasks',
    summary: 'Read one task',
    description:
      'One task: name, prompt, skill, data sources, schedule or due time, enabled flag, next run. Its runs: ' +
      '`view: runs` with `taskId`.',
    method: 'GET',
    path: '/api/projects/[id]/tasks/[taskId]',
    params: taskParams,
    load: () => import('@/app/api/projects/[id]/tasks/[taskId]/route'),
  },
  {
    name: 'task-create',
    domain: 'tasks',
    summary: 'Create a standing or one-off task',
    description:
      'Create a task: name, prompt, optional skill and data sources, and a 5-field cron with an IANA timezone or ' +
      'a one-time `dueAt` (neither: it runs only by `act: run`). Each run files a report. Answers `{ task }`.',
    method: 'POST',
    path: '/api/projects/[id]/tasks',
    params: projectParams,
    body: createJobSchema,
    load: () => import('@/app/api/projects/[id]/tasks/route'),
  },
  {
    name: 'task-delegate',
    domain: 'tasks',
    summary: 'Hand a piece of work to a task',
    description:
      'Hand work to a task that runs on its own after this conversation, with the asker’s rights. `kind`: `compliance_check` ' +
      '(check the project against building law and norms), `submission_check` (is a permit submission complete), `document` ' +
      '(write a document, such as a report or a letter, and file it as a draft), `revision` (revise a draft a reviewer sent ' +
      'back; takes the version it revises). Other work: `act: create` with a prompt. `goal` is the work in the asker’s words. `due` is a ' +
      'date (`YYYY-MM-DD`) or instant for a one-time task. `cadence` is a 5-field cron that makes a recurring schedule instead ' +
      '(in `cadenceTimezone`, UTC by default; needs project:skills:manage). Answers the task: `taskId`, `title`, `status`, ' +
      '`conversationId` of its run, `dueAt`, `scheduled` and `nextRunAt`. The work is created, not done.',
    method: 'POST',
    path: '/api/projects/[id]/tasks/delegate',
    params: projectParams,
    body: delegateTaskRequestSchema,
    feature: FEATURE_FLAGS.taskAutomation,
    load: () => import('@/app/api/projects/[id]/tasks/delegate/route'),
  },
  {
    name: 'task-update',
    domain: 'tasks',
    summary: 'Change a task',
    description:
      'Patch a task’s name, prompt, skill, data sources, schedule, due time or `enabled` (false pauses it).',
    method: 'PATCH',
    path: '/api/projects/[id]/tasks/[taskId]',
    params: taskParams,
    body: patchJobSchema,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/tasks/[taskId]/route'),
  },
  {
    name: 'task-delete',
    domain: 'tasks',
    summary: 'Delete a task',
    description:
      'Permanently delete a task; its runs stay, with `taskId` null. To pause it, `act: update` `enabled: false`.',
    method: 'DELETE',
    path: '/api/projects/[id]/tasks/[taskId]',
    params: taskParams,
    destructive: true,
    load: () => import('@/app/api/projects/[id]/tasks/[taskId]/route'),
  },
  {
    name: 'task-run-start',
    domain: 'tasks',
    links: 'task-run',
    summary: 'Run a task now',
    description:
      'Run a task now. 409 when it is disabled; at capacity the run is `skipped`, the reason in `error`. ' +
      'Answers `{ run }`; poll task-get `view: run`.',
    method: 'POST',
    path: '/api/projects/[id]/tasks/[taskId]/run',
    params: taskParams,
    load: () => import('@/app/api/projects/[id]/tasks/[taskId]/run/route'),
  },
  {
    name: 'project-task-run-list',
    domain: 'tasks',
    links: 'task-run',
    summary: 'List the task runs of a project',
    description:
      'A project’s task runs, newest first, with status, `taskId`, review and filed document. Filter by ' +
      '`taskId`, `kind`, `status`, `review` (`none`: awaiting ' +
      'task-change `act: run-review`). Answers `{ runs, nextCursor }`, at most ' +
      `${TASK_PAGE_MAX_LIMIT} a page; pass \`nextCursor\` as \`cursor\` for the next.`,
    method: 'GET',
    path: '/api/projects/[id]/runs',
    params: projectParams,
    query: taskRunListQuerySchema,
    load: () => import('@/app/api/projects/[id]/runs/route'),
  },
  {
    name: 'task-run-review',
    domain: 'tasks',
    links: 'task-run',
    summary: 'Accept or reject a finished task run',
    description:
      'Accept or reject a finished run (`decision`); a rejection’s `reason` is told to the task’s next run. ' +
      'Judge its `report` from task-get `view: run`. Answers `{ run }`.',
    method: 'POST',
    path: '/api/projects/[id]/runs/[runId]/review',
    params: runParams,
    body: reviewTaskSchema,
    load: () => import('@/app/api/projects/[id]/runs/[runId]/review/route'),
  },
  {
    name: 'task-run-get',
    domain: 'tasks',
    links: 'task-run',
    summary: 'Read one task run and what it produced',
    description:
      'One task run: status, `taskId`, its message, ledger (phase, documents read) and `report`: `text` (first ' +
      `${RUN_REPORT_MAX_CHARS} chars, \`truncated\` when cut; null while running or if its conversation is ` +
      'closed to you) and `filedDocumentId` (document-get).',
    method: 'GET',
    path: '/api/projects/[id]/runs/[runId]',
    params: runParams,
    query: runViewQuerySchema,
    load: () => import('@/app/api/projects/[id]/runs/[runId]/route'),
  },
  {
    name: 'task-run-cancel',
    domain: 'tasks',
    links: 'task-run',
    summary: 'Stop a running task run',
    description:
      'Stop a running run; 409 when it can no longer stop. Answers the run view; the ledger turns `cancelled` ' +
      'later (task-get `view: run`).',
    method: 'POST',
    path: '/api/projects/[id]/runs/[runId]/cancel',
    params: runParams,
    destructive: true,
    load: () => import('@/app/api/projects/[id]/runs/[runId]/cancel/route'),
  },
  {
    name: 'task-run-document-add',
    domain: 'tasks',
    summary: 'Add a document to a running run’s basis',
    description:
      'Give a running run one more document to read in full (`name` as listed, optional `title`, `shelf`). ' +
      'Restricted-folder documents are refused. Answers the run view.',
    method: 'POST',
    path: '/api/projects/[id]/runs/[runId]/documents',
    params: runParams,
    body: planDocumentSchema,
    load: () => import('@/app/api/projects/[id]/runs/[runId]/documents/route'),
  },
  {
    name: 'task-run-write-now',
    domain: 'tasks',
    summary: 'Tell a task run to write its report now',
    description:
      'Make a research run stop gathering and write its report now. Answers the run view; task-get `view: run` shows ' +
      'the report.',
    method: 'POST',
    path: '/api/projects/[id]/runs/[runId]/write-now',
    params: runParams,
    load: () => import('@/app/api/projects/[id]/runs/[runId]/write-now/route'),
  },
  {
    name: 'task-template-list',
    domain: 'tasks',
    summary: 'List the task templates a project can start from',
    description:
      'The templates a task can be made from: ' + PRODUCT_NAME + '’s own and the office’s, each with its prompt, skill, ' +
      'how many files it needs, the guidelines it offers, its usual cadence and `canEdit`. Answers `{ templates, nextCursor }`, ' +
      `at most ${TEMPLATE_PAGE_MAX_LIMIT} a page; pass \`nextCursor\` as \`cursor\` for the next.`,
    method: 'GET',
    path: '/api/projects/[id]/task-templates',
    params: projectParams,
    query: templateListQuerySchema,
    load: () => import('@/app/api/projects/[id]/task-templates/route'),
  },
  {
    name: 'task-template-save',
    domain: 'tasks',
    summary: 'Save a task as a template for the whole office',
    description:
      'Save a task’s prompt, skill, how many files it needs and cadence as an office template every project can start from; ' +
      'its project files stay behind. Optional `name`, `description`, `category`. Answers the template.',
    method: 'POST',
    path: '/api/projects/[id]/tasks/[taskId]/template',
    params: taskParams,
    body: saveAsTemplateSchema,
    load: () => import('@/app/api/projects/[id]/tasks/[taskId]/template/route'),
  },
  {
    name: 'task-template-update',
    domain: 'tasks',
    summary: 'Change an office task template',
    description:
      'Change an office template’s `name`, `description`, `category` or `prompt`; its author or org:skills:manage. ' +
      'Answers the template.',
    method: 'PATCH',
    path: '/api/projects/[id]/task-templates/[templateId]',
    params: templateParams,
    body: editTemplateSchema,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/task-templates/[templateId]/route'),
  },
  {
    name: 'task-template-delete',
    domain: 'tasks',
    summary: 'Delete an office task template',
    description:
      'Delete an office template for good; tasks made from it keep their own prompt. Its author or org:skills:manage.',
    method: 'DELETE',
    path: '/api/projects/[id]/task-templates/[templateId]',
    params: templateParams,
    destructive: true,
    load: () => import('@/app/api/projects/[id]/task-templates/[templateId]/route'),
  },
  {
    name: 'task-pin',
    domain: 'tasks',
    summary: 'Pin a task to the top of the project’s list',
    description: 'Pin a task to the top of the project’s task list, for a task run again and again. Answers the task.',
    method: 'PUT',
    path: '/api/projects/[id]/tasks/[taskId]/pin',
    params: taskParams,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/tasks/[taskId]/pin/route'),
  },
  {
    name: 'task-unpin',
    domain: 'tasks',
    summary: 'Unpin a task',
    description: 'Take a pinned task off the top of the project’s list; the task stays as it is. Answers the task.',
    method: 'DELETE',
    path: '/api/projects/[id]/tasks/[taskId]/pin',
    params: taskParams,
    destructive: false,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/tasks/[taskId]/pin/route'),
  },
] as const satisfies readonly AgentOperation[]
