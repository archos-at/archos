import {
  askParamsSchema,
  ASK_WAIT_SECONDS,
  createAskSchema,
  getAskQuerySchema,
} from '@/lib/agent-asks/ask-wire'
import type { AgentOperation } from '../operation'
import { generatedAt } from '../ai-generated-meta'
import { PRODUCT_NAME } from '@/lib/brand'

export const consultOperations = [
  {
    name: 'agent-ask-create',
    domain: 'conversations',
    links: 'conversation',
    summary: 'Ask ' + PRODUCT_NAME + ' a question and get its answer',
    description:
      'Asks ' + PRODUCT_NAME + ', the office’s own agent, as the signed-in person: it answers from the office’s documents, ' +
      'the project’s files and building law, and may file a document. ' +
      `Waits up to ${ASK_WAIT_SECONDS} s (less with waitSeconds). "completed" carries answer.text, answer.sources ` +
      '(documentId, name, page, a url opening the cited page) and answer.confidence (level, reason), which is checked after the answer ' +
      'is written: while answer.confidencePending is true, agent-ask-get reads it some seconds later. An answer without sources ' +
      'is not grounded in a document. "submitted" or "working": call agent-ask-get at once; it waits. ' +
      '"rejected" or "failed" say why (spent budget, busy conversation). Pass projectId (from project-list) to ask ' +
      'about one project: without it ' + PRODUCT_NAME + ' answers for the office as a whole, reads no project’s files, ' +
      'and files a new chat on the person’s personal side (personal=false: on none). ' +
      'conversationId follows up an earlier ask, only one this operation started: omit it to start one, never pass ' +
      'an id from conversation-change `act: create`. focus asks about one document (documentId), or one place on one of its ' +
      'pages (region: page and an outline), which the answer looks at first. Uses the organization’s model budget.',
    method: 'POST',
    path: '/api/agent-asks',
    body: createAskSchema,
    generatedContent: generatedAt('answer'),
    load: () => import('@/app/api/agent-asks/route'),
  },
  {
    name: 'agent-ask-get',
    domain: 'conversations',
    links: 'conversation',
    summary: 'Read an ask to ' + PRODUCT_NAME + ', and its answer once there',
    description:
      'The ask agent-ask started, by its id: its state, the answer once "completed" (with its sources and confidence, as agent-ask), ' +
      'the documents ' +
      `${PRODUCT_NAME} filed, or the reason it failed. Waits up to ${ASK_WAIT_SECONDS} s for the answer (waitSeconds: 0 ` +
      'does not); call again at once while "working". ' +
      'Only the person the ask was made for can read it.',
    method: 'GET',
    path: '/api/agent-asks/[id]',
    params: askParamsSchema,
    query: getAskQuerySchema,
    generatedContent: generatedAt('answer'),
    load: () => import('@/app/api/agent-asks/[id]/route'),
  },
  {
    name: 'agent-ask-cancel',
    domain: 'conversations',
    summary: 'Stop ' + PRODUCT_NAME + ' working on an ask',
    description:
      'Stops the turn of an ask that is still "submitted" or "working"; the ask ends "canceled" and whatever ' +
      PRODUCT_NAME + ' already wrote stays in the conversation. Refused (409) once the ask has ended. The id comes ' +
      'from `act: ask`.',
    method: 'POST',
    path: '/api/agent-asks/[id]/cancel',
    params: askParamsSchema,
    idempotent: true,
    load: () => import('@/app/api/agent-asks/[id]/cancel/route'),
  },
] as const satisfies readonly AgentOperation[]
