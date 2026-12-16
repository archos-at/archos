/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { needsThePerson } from '../confirmation'
import type { OperationInput } from '../dispatch'
import { agentWritesOf, isPinnedForAgent, pinnedToolName } from '../exposure'
import type { AgentPrincipal } from '../principal'
import { routeCall } from '../variants'
import { agentAsk, conversationChange, conversationGet, conversationMessageChange, feedbackChange, feedbackGet } from './conversation-operations'
import { routeNamesOfRow, variantKeyOfRoute } from './merged-routes'

const CONVERSATION = 's_5b1e7c2a_9d4f_4c3b_8a6e_2f1d0c9b8a7e'
const session = {
  userId: 'user_eval',
  email: 'eval@example.test',
  name: 'Eval',
  accessToken: '',
  organizationId: 'org_eval',
  organizationMembershipId: 'om_eval',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const agent: AgentPrincipal = { actor: 'external_agent', session, clientId: 'eval', scopes: [] }

type Given = OperationInput & { readonly act?: string; readonly view?: string }

function routed(op: Parameters<typeof routeCall>[0], input: Given) {
  const call = routeCall(op, input)
  if ('refusal' in call) throw new Error(call.refusal)
  return { name: call.op.name, input: call.input, variant: call.variant }
}

describe('the conversation operations run one route per call', () => {
  it('reads one conversation by default, so an old conversation-get call still reads one', () => {
    expect(routed(conversationGet, { params: { id: CONVERSATION } })).toEqual({
      name: 'conversation-get',
      input: { params: { id: CONVERSATION } },
      variant: 'one',
    })
    expect(routed(conversationGet, { view: 'messages', params: { id: CONVERSATION } }).name).toBe('conversation-message-list')
    expect(routed(conversationGet, { view: 'draft-pdf', params: { id: CONVERSATION }, query: { path: 'a.docx' } }).name).toBe(
      'conversation-draft-rendition-get',
    )
  })

  it('files a draft through conversation-draft-file, without the act', () => {
    const body = { path: 'Aktenvermerk.docx' }
    expect(routed(conversationMessageChange, { act: 'draft-file', params: { id: CONVERSATION }, body })).toEqual({
      name: 'conversation-draft-file',
      input: { params: { id: CONVERSATION }, body },
      variant: 'draft-file',
    })
  })

  it('asks by default, so a call without act still asks', () => {
    expect(routed(agentAsk, { body: { question: 'Welche Gebäudeklasse?' } }).name).toBe('agent-ask-create')
    expect(routed(agentAsk, { act: 'cancel', params: { id: 'ask_1' } }).name).toBe('agent-ask-cancel')
  })

  it('reads the person’s own feedback by default, and the office’s by view', () => {
    expect(routed(feedbackGet, {}).name).toBe('feedback-report-list')
    expect(routed(feedbackGet, { view: 'office' }).name).toBe('feedback-office-report-list')
  })

  it('refuses a conversation-change or feedback-change without an act, naming the acts', () => {
    expect(routeCall(conversationChange, { params: { id: CONVERSATION } })).toEqual({
      refusal: expect.stringContaining('needs act: one of create, open-for-document, update'),
    })
    expect(routeCall(feedbackChange, {})).toEqual({ refusal: expect.stringContaining('needs act: one of report, reply') })
  })
})

describe('a conversation variant keeps the rules of its route', () => {
  it('asks the person before deleting a conversation, not before starting one', () => {
    const remove: Given = { act: 'delete', params: { id: CONVERSATION } }
    const start: Given = { act: 'create', body: { id: CONVERSATION } }
    expect(needsThePerson(agent, { operation: 'conversation-change', input: remove })).toBe(true)
    expect(needsThePerson(agent, { operation: 'conversation-change', input: start })).toBe(false)
  })

  it('keeps conversation_draft_file a pinned tool, under its variant row', () => {
    expect(variantKeyOfRoute('conversation-draft-file')).toBe('conversation-message-change#draft-file')
    expect(routeNamesOfRow('conversation-message-change#draft-file')).toEqual(['conversation-draft-file'])
    expect(isPinnedForAgent('conversation-draft-file')).toBe(true)
    expect(pinnedToolName('conversation-draft-file')).toBe('conversation_draft_file')
    expect(agentWritesOf('conversation-draft-file')).toBe('direct')
  })

  it('keeps agent-ask-create answering under its old name', () => {
    expect(variantKeyOfRoute('agent-ask-create')).toBe('agent-ask#ask')
    expect(routeNamesOfRow('agent-ask#ask')).toEqual(['agent-ask-create'])
  })
})
