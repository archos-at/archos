import { z } from 'zod'
import { workModeOfficeSchema, workModeQuerySchema, workModeRequestSchema } from '@/lib/autonomy/wire'
import { isRecord } from '../json-record'
import type { AgentOperation } from '../operation'

export const workModeOperations = [
  {
    name: 'work-mode-get',
    domain: 'organization',
    summary: 'Read the person’s work mode',
    description:
      'The person’s own switch. `mode`: `ask`, every change waits for their yes; the other, what is measured as safe and has a way back is ' +
      'done at once and told, the rest still waits. `allowed` is false where the office switched that off; `backToAsking` says that ' +
      '`conversationId` went back to `ask`, because results came out otherwise than announced.',
    method: 'GET',
    path: '/api/user/work-mode',
    query: workModeQuerySchema,
    load: () => import('@/app/api/user/work-mode/route'),
  },
  {
    name: 'work-mode-set',
    domain: 'organization',
    summary: 'Set the person’s work mode',
    description:
      'Sets the person’s own switch, never unasked. `mode: ask` has everything wait until they say yes again; the other value has what is ' +
      'measured as safe done at once and told with a way back, which only the person can decide.',
    method: 'PUT',
    path: '/api/user/work-mode',
    body: workModeRequestSchema,
    idempotent: true,
    personDecidesWhen: ({ body }) => isRecord(body) && body.mode === 'report',
    standsAlone: async () => (await import('@/lib/autonomy/plain')).askingAgainStandsAlone,
    load: () => import('@/app/api/user/work-mode/route'),
  },
  {
    name: 'organization-work-mode-get',
    domain: 'organization',
    summary: 'Read whether the office lets safe changes be done without asking',
    description:
      'Whether members may have safe changes done and told instead of asked about. Unset, they may. Any member may read. ' +
      'Change with control-change `act: work-mode`.',
    method: 'GET',
    path: '/api/organization/work-mode',
    load: () => import('@/app/api/organization/work-mode/route'),
  },
  {
    name: 'organization-work-mode-set',
    domain: 'organization',
    summary: 'Let safe changes be done without asking in this office, or have everything asked',
    description:
      'Off, every change by the agent waits for a yes in the whole office at once, whatever a member chose. Needs org:settings:manage.',
    method: 'PUT',
    path: '/api/organization/work-mode',
    body: workModeOfficeSchema,
    sensitivity: 'control',
    load: () => import('@/app/api/organization/work-mode/route'),
  },
  {
    name: 'proposal-take-back',
    domain: 'collaboration',
    summary: 'Take back a change that was done without asking',
    description:
      'Takes back one change the agent did on the person’s standing yes. 409 `proposal-changed-since` when somebody worked on it since, ' +
      '`proposal-not-revertible` when it was taken back already. Runs with the person’s rights.',
    method: 'POST',
    path: '/api/proposals/[id]/take-back',
    params: z.object({ id: z.string().describe('The proposal id (a UUID), from proposal-get `view: list` or the answer’s card.') }),
    personDecides: true,
    load: () => import('@/app/api/proposals/[id]/take-back/route'),
  },
] as const satisfies readonly AgentOperation[]
