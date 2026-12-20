import { z } from 'zod'
import {
  intakeReadingNeedsQuerySchema,
  intakeReadingRecordRequestSchema,
  intakeReadingWithdrawRequestSchema,
} from '@/lib/project-intake/types'
import type { AgentOperation } from '../operation'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })

export const projectIntakeReadingOperations = [
  {
    name: 'project-intake-reading-needs',
    domain: 'projects',
    summary: 'Read what an intake reading still needs',
    description:
      'The needs the project’s profile still has, the files no reading has opened, and the mode, for the intake reading `jobId` names. ' +
      'Only the reading the project is running answers; any other `jobId` is a 409 with reason `stale-reading`. The intake reading calls it in its own run.',
    method: 'GET',
    path: '/api/projects/[id]/intake/reading/needs',
    params: projectParams,
    query: intakeReadingNeedsQuerySchema,
    load: () => import('@/app/api/projects/[id]/intake/reading/needs/route'),
  },
  {
    name: 'project-intake-reading-record',
    domain: 'projects',
    summary: 'Record values an intake reading found in the documents',
    description:
      'One reading records what a document states for the project: up to 20 values per call, each with its key, value and evidence (file name, page, quote). ' +
      'They become suggestions a person confirms. Answers one result per value and the needs they opened. ' +
      'A 409 with reason `stale-reading` means the reading is no longer the project’s current one.',
    method: 'POST',
    path: '/api/projects/[id]/intake/reading/record',
    params: projectParams,
    body: intakeReadingRecordRequestSchema,
    load: () => import('@/app/api/projects/[id]/intake/reading/record/route'),
  },
  {
    name: 'project-intake-reading-withdraw',
    domain: 'projects',
    summary: 'Withdraw values an intake reading suggested',
    description:
      'Takes back up to 20 suggestions this reading recorded, by key, when a document does not state them for the project. ' +
      'Refuses values a person gave or confirmed. Answers one result per key. A 409 with reason `stale-reading` means the reading is no longer current.',
    method: 'POST',
    path: '/api/projects/[id]/intake/reading/withdraw',
    params: projectParams,
    body: intakeReadingWithdrawRequestSchema,
    load: () => import('@/app/api/projects/[id]/intake/reading/withdraw/route'),
  },
] as const satisfies readonly AgentOperation[]
