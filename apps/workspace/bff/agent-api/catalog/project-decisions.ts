import { z } from 'zod'
import {
  answerDecisionsSchema,
  correctDecisionSchema,
  decideQuestionSchema,
  listDecisionsQuerySchema,
  recordDecisionSchema,
  setReplacedSchema,
} from '@/lib/project-decisions/wire'
import type { AgentOperation } from '../operation'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })
const decisionParams = projectParams.extend({ decisionId: z.guid().describe('The decision id, from decision-get `view: list`.') })

export const projectDecisionOperations = [
  {
    name: 'project-decision-list',
    domain: 'projects',
    summary: 'List what a project decided',
    description:
      'The decision log of a project: what holds (`confirmed`), what still waits for one person (`unconfirmed`), what is `open`, and what was ' +
      '`replaced`, each with who decided it, when, and what it replaces. An `unconfirmed` one never holds: say so, and name `askedName`. ' +
      '`hints` are internal decisions the person may not read: say that one exists and whom to ask.',
    method: 'GET',
    path: '/api/projects/[id]/decisions',
    params: projectParams,
    query: listDecisionsQuerySchema,
    load: () => import('@/app/api/projects/[id]/decisions/route'),
  },
  {
    name: 'project-decision-get',
    domain: 'projects',
    summary: 'Read one decision with its sources and history',
    description: 'One decision, where it was said or written with the exact sentence, and everything done to it since with the wording from before.',
    method: 'GET',
    path: '/api/projects/[id]/decisions/[decisionId]',
    params: decisionParams,
    load: () => import('@/app/api/projects/[id]/decisions/[decisionId]/route'),
  },
  {
    name: 'project-decision-record',
    domain: 'projects',
    summary: 'Record a decision, or a question still to be decided',
    description:
      'Puts one sentence into the project’s decision log. It holds at once when the person decided it themselves; anybody else who decided is asked ' +
      'to confirm it first. Everyone in the project reads it unless `internal`. What you found in a document or a mail rather than were told goes in ' +
      'with `source.quote`. Look at decision-get `view: list` first: the same decision is not recorded twice.',
    method: 'POST',
    path: '/api/projects/[id]/decisions',
    params: projectParams,
    body: recordDecisionSchema,
    load: () => import('@/app/api/projects/[id]/decisions/route'),
  },
  {
    name: 'project-decision-correct',
    domain: 'projects',
    summary: 'Correct a slip in a decision, or sort it under another topic',
    description:
      'Fixes the wording, day, reason or topic; the old words stay in the history. A changed mind is not a correction: record a new decision that `replaces` this one.',
    method: 'PATCH',
    path: '/api/projects/[id]/decisions/[decisionId]',
    params: decisionParams,
    body: correctDecisionSchema,
    load: () => import('@/app/api/projects/[id]/decisions/[decisionId]/route'),
  },
  {
    name: 'project-decision-decide',
    domain: 'projects',
    summary: 'Write down what was decided on an open question',
    description: 'Turns an `open` question into a decision. The question stays on record beside it.',
    method: 'POST',
    path: '/api/projects/[id]/decisions/[decisionId]/decide',
    params: decisionParams,
    body: decideQuestionSchema,
    load: () => import('@/app/api/projects/[id]/decisions/[decisionId]/decide/route'),
  },
  {
    name: 'project-decision-replaces-set',
    domain: 'projects',
    summary: 'Say which earlier decisions a decision replaces',
    description:
      'Sets the whole list of earlier decisions this one takes the place of, for good or for a part (`onlyFor`); an empty list takes it back. ' +
      'It takes effect once this decision is confirmed.',
    method: 'PUT',
    path: '/api/projects/[id]/decisions/[decisionId]/replaces',
    params: decisionParams,
    body: setReplacedSchema,
    load: () => import('@/app/api/projects/[id]/decisions/[decisionId]/replaces/route'),
  },
  {
    name: 'project-decision-answer',
    domain: 'projects',
    summary: 'Confirm, pass on or deny decisions the person is asked about',
    description:
      'The person’s own answer to decisions waiting for them (decision-get `view: list`, `waitingForMe: true`), many at once. ' +
      'Never answer for them: only what they said. A project lead may answer in the place of a colleague.',
    method: 'POST',
    path: '/api/projects/[id]/decisions/answers',
    params: projectParams,
    body: answerDecisionsSchema,
    personDecides: true,
    load: () => import('@/app/api/projects/[id]/decisions/answers/route'),
  },
] as const satisfies readonly AgentOperation[]
