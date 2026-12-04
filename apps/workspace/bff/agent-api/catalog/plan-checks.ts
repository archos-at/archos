import { z } from 'zod'
import {
  cancelPlanCheckRequestSchema,
  createPlanCheckRequestSchema,
  finishPlanCheckRequestSchema,
  linkFindingsRequestSchema,
  planCheckAppPath,
  planCheckListQuerySchema,
  recordPointsRequestSchema,
  updatePlanCheckRequestSchema,
} from '@/lib/plan-checks/wire'
import type { AgentOperation } from '../operation'

const projectParams = z.object({ id: z.string().describe('The project id, from project-list.') })

const checkParams = projectParams.extend({
  checkId: z.string().describe('The plan check id, from plan-check-list or plan-check-create.'),
})

const RECORDS = 'Only while it runs (409 otherwise); runs without a card.'

export const planCheckOperations = [
  {
    name: 'plan-check-list',
    domain: 'review',
    summary: 'List the plan checks of a project',
    description:
      'A project’s plan checks, newest first, with status, progress and finding count. Read one with plan-check-get.',
    method: 'GET',
    path: '/api/projects/[id]/plan-checks',
    params: projectParams,
    query: planCheckListQuerySchema,
    load: () => import('@/app/api/projects/[id]/plan-checks/route'),
  },
  {
    name: 'plan-check-create',
    domain: 'review',
    summary: 'Propose a plan check: what is compared, the focus and the check points',
    description:
      'Drafts a plan check (planned) the person then starts: files of this project (from document-list), focus, check points. ' +
      'Runs without a card: the planned check is the proposal. Change it with plan-check-update.',
    method: 'POST',
    path: '/api/projects/[id]/plan-checks',
    params: projectParams,
    body: createPlanCheckRequestSchema,
    agentRecordsOwnWork: true,
    load: () => import('@/app/api/projects/[id]/plan-checks/route'),
  },
  {
    name: 'plan-check-get',
    domain: 'review',
    summary: 'Read a plan check: files, check points, findings and coverage',
    description:
      'One plan check: files and revisions, check points with outcome and reason, findings (annotation ids, each with its page and its place as [x, y, w, h] in page shares), counts and coverage.',
    method: 'GET',
    path: '/api/projects/[id]/plan-checks/[checkId]',
    params: checkParams,
    load: () => import('@/app/api/projects/[id]/plan-checks/[checkId]/route'),
  },
  {
    name: 'plan-check-update',
    domain: 'review',
    summary: 'Change a planned plan check',
    description:
      'Changes a planned check; `documents` and `points` replace the lists. 409 once it runs. Runs without a card.',
    method: 'PATCH',
    path: '/api/projects/[id]/plan-checks/[checkId]',
    params: checkParams,
    body: updatePlanCheckRequestSchema,
    idempotent: true,
    agentRecordsOwnWork: true,
    load: () => import('@/app/api/projects/[id]/plan-checks/[checkId]/route'),
  },
  {
    name: 'plan-check-start',
    domain: 'review',
    summary: 'Start a plan check the person confirmed',
    description:
      'Starts a planned check and hands it to the agent in a project conversation. Only the person’s yes starts it: ' +
      'call it only when they asked to start this one.',
    method: 'POST',
    path: '/api/projects/[id]/plan-checks/[checkId]/start',
    params: checkParams,
    requiresPersonConfirmation: {
      decideAt: (input) => {
        const params = (input.params ?? {}) as { id?: string; checkId?: string }
        return planCheckAppPath(params.id ?? '', params.checkId ?? '')
      },
    },
    load: () => import('@/app/api/projects/[id]/plan-checks/[checkId]/start/route'),
  },
  {
    name: 'plan-check-point-record',
    domain: 'review',
    summary: 'Record the outcome of check points of a running plan check',
    description:
      'Records points as checked, not_checked or undecidable (the last two with a reason the person reads); `add` appends points. ' +
      RECORDS,
    method: 'POST',
    path: '/api/projects/[id]/plan-checks/[checkId]/points',
    params: checkParams,
    body: recordPointsRequestSchema,
    idempotent: true,
    agentRecordsOwnWork: true,
    load: () => import('@/app/api/projects/[id]/plan-checks/[checkId]/points/route'),
  },
  {
    name: 'plan-check-finding-add',
    domain: 'review',
    summary: 'Link annotations to a running plan check as its findings',
    description:
      'Makes annotations you set on the check’s files its findings; others come back in `refused`. ' + RECORDS,
    method: 'POST',
    path: '/api/projects/[id]/plan-checks/[checkId]/findings',
    params: checkParams,
    body: linkFindingsRequestSchema,
    idempotent: true,
    agentRecordsOwnWork: true,
    load: () => import('@/app/api/projects/[id]/plan-checks/[checkId]/findings/route'),
  },
  {
    name: 'plan-check-finish',
    domain: 'review',
    summary: 'Finish a running plan check with its summary',
    description:
      'Ends a running check with a summary; open points become not reached. ' + RECORDS,
    method: 'POST',
    path: '/api/projects/[id]/plan-checks/[checkId]/finish',
    params: checkParams,
    body: finishPlanCheckRequestSchema,
    agentRecordsOwnWork: true,
    load: () => import('@/app/api/projects/[id]/plan-checks/[checkId]/finish/route'),
  },
  {
    name: 'plan-check-cancel',
    domain: 'review',
    summary: 'Cancel a plan check, keeping what it found',
    description:
      'Cancels a planned or running check; what it found stays. 409 once ended.',
    method: 'POST',
    path: '/api/projects/[id]/plan-checks/[checkId]/cancel',
    params: checkParams,
    body: cancelPlanCheckRequestSchema,
    load: () => import('@/app/api/projects/[id]/plan-checks/[checkId]/cancel/route'),
  },
] as const satisfies readonly AgentOperation[]
