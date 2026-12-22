import { z } from 'zod'
import type { AgentOperation } from '../operation'
import { issueAssigneesQuerySchema } from '@/lib/project-issues/assignees-wire'
import { issuesOfChatQuerySchema } from '@/lib/project-issues/of-chat-wire'
import { createIssueReplySchema, createProjectIssueSchema, updateProjectIssueSchema } from '@/lib/project-issues/wire'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })
const issueParams = projectParams.extend({
  issueId: z.guid().describe('The issue id, from `issues` of issue-get `view: project-list`.'),
})

export const projectIssueOperations = [
  {
    name: 'project-issue-create',
    domain: 'review',
    summary: 'Hand an answer over as an open point',
    description:
      'Makes one answer of a project chat, or a finding in it (`body`), an open point of the project with an assignee and a due date. ' +
      'Everyone in the project reads the point and that one answer, never the rest of the chat; the assignee is told in their inbox. ' +
      'Refused with 409 answer-not-for-the-project when the chat draws on material not everyone may open. ' +
      'Several findings of one answer each become a point of their own, each with its `body`. The same text of the same answer a second ' +
      'time is refused with 409 answer-already-handed-over: ask the person, then send `again: true`. ' +
      'For an answer that names a place on a document use issue-import `from: answer`.',
    method: 'POST',
    path: '/api/projects/[id]/issues',
    params: projectParams,
    body: createProjectIssueSchema,
    load: () => import('@/app/api/projects/[id]/issues/route'),
  },
  {
    name: 'project-issue-get',
    domain: 'review',
    summary: 'Read an open point handed over from an answer',
    description:
      'The point with its status, assignee and due date, its `replies`, the `answer` it came from with its citations, `canChange`, and `chat` when the ' +
      'person may open the conversation it stands in.',
    method: 'GET',
    path: '/api/projects/[id]/issues/[issueId]',
    params: issueParams,
    load: () => import('@/app/api/projects/[id]/issues/[issueId]/route'),
  },
  {
    name: 'project-issue-update',
    domain: 'review',
    summary: 'Reassign, date, reword, resolve or reopen an open point handed over from an answer',
    description:
      'Changes one point that came from an answer and tells the new assignee, or on closing the person who handed it over. ' +
      'Send `expectedStatus` as last read; 409 issue-moved-on means someone was faster.',
    method: 'PATCH',
    path: '/api/projects/[id]/issues/[issueId]',
    params: issueParams,
    body: updateProjectIssueSchema,
    load: () => import('@/app/api/projects/[id]/issues/[issueId]/route'),
  },
  {
    name: 'project-issue-chat-list',
    domain: 'review',
    summary: 'List the open points handed over from one chat',
    description:
      'Every point the answers of one project chat became, open or closed, each with the `messageId` of its answer, its assignee and status.',
    method: 'GET',
    path: '/api/projects/[id]/issues',
    params: projectParams,
    query: issuesOfChatQuerySchema,
    load: () => import('@/app/api/projects/[id]/issues/route'),
  },
  {
    name: 'project-issue-reply-create',
    domain: 'review',
    summary: 'Reply on an open point handed over from an answer',
    description:
      'Adds a reply to one point that came from an answer, and tells whoever handed it over, its assignee and everyone who replied before. ' +
      'A reply stays as written.',
    method: 'POST',
    path: '/api/projects/[id]/issues/[issueId]/replies',
    params: issueParams,
    body: createIssueReplySchema,
    load: () => import('@/app/api/projects/[id]/issues/[issueId]/replies/route'),
  },
  {
    name: 'project-issue-assignee-list',
    domain: 'collaboration',
    summary: 'List who can settle an open point in a project',
    description: 'The people who may work on the project (`id`, a project id) and so can be the assignee of an open point; `you` marks the person themselves.',
    method: 'GET',
    path: '/api/projects/[id]/issues/assignees',
    params: projectParams,
    query: issueAssigneesQuerySchema,
    load: () => import('@/app/api/projects/[id]/issues/assignees/route'),
  },
] as const satisfies readonly AgentOperation[]
