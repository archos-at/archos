import { z } from 'zod'
import {
  answerDecisionsSchema,
  correctDecisionSchema,
  decideQuestionSchema,
  listDecisionsQuerySchema,
  recordDecisionSchema,
  renameDecisionTopicSchema,
  setAttachedSchema,
  setReplacedSchema,
} from '@/lib/project-decisions/wire'
import { DECISION_OPERATIONS, type DecisionOperation } from '@/lib/project-decisions/operations'
import type { AgentOperation } from '../operation'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })
const decisionParams = projectParams.extend({ decisionId: z.guid().describe('The decision id, from project-get `view: decisions`.') })

const inWords =
  (operation: DecisionOperation): NonNullable<AgentOperation['askedInWords']> =>
  async (session, input) =>
    (await import('@/lib/project-decisions/asked-in-words')).decisionChangeInWords(session, operation, input)
/** Read before the person is asked as well: a decision that moved on, or that they may not read, is refused and not put to them. */
const readFirst = (operation: DecisionOperation) => ({ askedInWords: inWords(operation), checkBeforeAsking: inWords(operation) })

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
      'with `source.quote`. Look at project-get `view: decisions` first: the same decision is not recorded twice.',
    method: 'POST',
    path: '/api/projects/[id]/decisions',
    params: projectParams,
    body: recordDecisionSchema,
    askedInWords: inWords(DECISION_OPERATIONS.record),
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
    ...readFirst(DECISION_OPERATIONS.correct),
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
    askedInWords: inWords(DECISION_OPERATIONS.decide),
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
    ...readFirst(DECISION_OPERATIONS.replaces),
    load: () => import('@/app/api/projects/[id]/decisions/[decisionId]/replaces/route'),
  },
  {
    name: 'project-decision-answer',
    domain: 'projects',
    summary: 'Confirm, pass on or deny decisions the person is asked about',
    description:
      'The person’s own answer to decisions waiting for them (project-get `view: decisions`, `waitingForMe: true`), many at once. ' +
      'Never answer for them: only what they said. A project lead may answer in the place of a colleague.',
    method: 'POST',
    path: '/api/projects/[id]/decisions/answers',
    params: projectParams,
    body: answerDecisionsSchema,
    personDecides: true,
    ...readFirst(DECISION_OPERATIONS.answer),
    load: () => import('@/app/api/projects/[id]/decisions/answers/route'),
  },
  {
    name: 'project-decision-attachments-set',
    domain: 'projects',
    summary: 'Attach files or pages to a decision, or take them off',
    description:
      'Lays documents of the project with a decision (`documentIds`), or takes some off (`takeOff`, ids of its `sources`). The sentence stands without ' +
      'them and nobody is asked to confirm again; the history says who attached what and when. A new file is uploaded first, a new page written first. ' +
      'Each keeps the state it was attached in, so a document that changed later says so.',
    method: 'POST',
    path: '/api/projects/[id]/decisions/[decisionId]/attachments',
    params: decisionParams,
    body: setAttachedSchema,
    ...readFirst(DECISION_OPERATIONS.attach),
    load: () => import('@/app/api/projects/[id]/decisions/[decisionId]/attachments/route'),
  },
  {
    name: 'project-decision-topics',
    domain: 'projects',
    summary: 'List the topics and parts decisions are sorted by',
    description:
      'The topics of the project’s decision log and the parts of the project its decisions apply to, most used first, and `officeTopics`: names the ' +
      'office already uses in the person’s other projects. Take one of these before you make up a new one.',
    method: 'GET',
    path: '/api/projects/[id]/decisions/topics',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/decisions/topics/route'),
  },
  {
    name: 'project-decision-topic-rename',
    domain: 'projects',
    summary: 'Rename or merge a topic of the decision log',
    description:
      'Moves every decision of the project from topic `from` to `to`; an existing `to` merges, `to: null` ungroups. Each keeps the change in its history. ' +
      'Answers `{ moved }`. Only a project lead.',
    method: 'PATCH',
    path: '/api/projects/[id]/decisions/topics',
    params: projectParams,
    body: renameDecisionTopicSchema,
    load: () => import('@/app/api/projects/[id]/decisions/topics/route'),
  },
] as const satisfies readonly AgentOperation[]
