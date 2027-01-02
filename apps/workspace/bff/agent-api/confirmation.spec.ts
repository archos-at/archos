/**
 * @vitest-environment node
 */
import { webcrypto } from 'node:crypto'
import { CLIENT_CAPABILITIES_META_KEY, PROTOCOL_VERSION_META_KEY, CLIENT_INFO_META_KEY } from '@modelcontextprotocol/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./catalog/merged-routes', async (importOriginal) => {
  const fake = await import('./catalog')
  return {
    ...(await importOriginal<object>()),
    variantOfRoute: fake.variantOfRoute,
    variantKeyOfRoute: fake.variantKeyOfRoute,
    routeNamesOf: fake.routeNamesOf,
    isVariantRoute: fake.isVariantRoute,
  }
})
vi.mock('./catalog', async () => {
  const { FAKE_OPERATIONS } = await import('./test-operations')
  const { z } = await import('zod')
  const enc = encodeURIComponent
  const personDecides: import('./operation').AgentOperation = {
    name: 'held-item-file',
    domain: 'documents',
    summary: 'File a held item',
    description: 'Files an item that waits for a person into the project. Runs only on the person’s own yes.',
    method: 'POST',
    path: '/api/projects/[id]/held-items/file',
    params: z.object({ id: z.string().min(1) }),
    body: z.object({ itemId: z.string().min(1) }).strict(),
    requiresPersonConfirmation: {
      decideAt: (input) => `/app/projects/${enc(input.params?.id ?? '')}/files/held/${enc((input.body as { itemId: string }).itemId)}`,
    },
    load: async () => ({}),
  }
  const decidedOnly: import('./operation').AgentOperation = {
    name: 'offer-apply',
    domain: 'collaboration',
    summary: 'Apply an offer',
    description: 'Applies an offer someone made. Only the person decides it.',
    method: 'POST',
    path: '/api/offers/[id]/apply',
    params: z.object({ id: z.string().min(1) }),
    personDecides: true,
    load: async () => ({}),
  }
  const named: import('./operation').AgentOperation = {
    name: 'drawer-delete',
    domain: 'documents',
    summary: 'Delete a drawer',
    description: 'Deletes a drawer for good. Requires its exact name.',
    method: 'DELETE',
    path: '/api/drawers/[id]',
    params: z.object({ id: z.string().min(1) }),
    body: z.object({ confirmName: z.string().min(1) }).strict(),
    checkBeforeAsking: async (_session, input) => {
      const { BadRequestError } = await import('@/lib/api/errors')
      const { confirmName } = input.body as { confirmName: string }
      if (confirmName !== 'Plans') throw new BadRequestError(`The drawer is called "Plans", not "${confirmName}".`)
    },
    load: async () => ({}),
  }
  const release: import('./operation').AgentOperation = {
    name: 'release-publish',
    domain: 'documents',
    summary: 'Publish a release',
    description: 'Publishes an approved release. Only the person decides it, unless they handed it over.',
    method: 'POST',
    path: '/api/releases/[id]/publish',
    params: z.object({ id: z.string().min(1) }),
    personDecides: true,
    requiresPersonConfirmation: { decideAt: () => '/app/platform/countries' },
    handedOverAs: 'knowledge_publish',
    handsOverOnlyWhen: (input) => input.params?.id !== 'kept',
    load: async () => ({}),
  }
  const { LABEL_CHANGE, LABEL_ROUTES, fakeCatalog } = await import('./test-operations')
  return fakeCatalog([...FAKE_OPERATIONS, personDecides, decidedOnly, named, release, ...LABEL_ROUTES], [LABEL_CHANGE])
})
vi.mock('./exposure.config', async (importOriginal) => {
  const faked = (await import('./test-operations')).withFakeExposure(await importOriginal<typeof import('./exposure.config')>())
  return {
    ...faked,
    EXPOSURE: { ...faked.EXPOSURE, 'held-item-file': faked.EXPOSURE['organization-get#holds'], 'offer-apply': faked.EXPOSURE['organization-get#holds'], 'drawer-delete': faked.EXPOSURE['organization-get#holds'], 'release-publish': faked.EXPOSURE['organization-get#holds'] },
  }
})
vi.mock('./dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./dispatch')>()),
  callOperation: vi.fn(),
}))
vi.mock('./operation-targets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./operation-targets')>()),
  describeTargets: vi.fn(),
}))
vi.mock('./operation-proposals', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./operation-proposals')>()),
  proposeOperation: vi.fn(),
}))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('@/lib/audit/after-commit', () => ({ recordAuditEventAfterCommit: vi.fn() }))
vi.mock('./handover', () => ({ isHandedOver: vi.fn() }))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { recordAuditEventAfterCommit } from '@/lib/audit/after-commit'
import { expectKeysToRoll } from '@/lib/signing-keys.fixtures'
import { CONFIRMATION_TTL_SECONDS } from './confirmation'
import { callOperation } from './dispatch'
import { isHandedOver } from './handover'
import { createAgentDoorHandler } from './mcp-server'
import { annotationsOf } from './operation'
import { describeTargets } from './operation-targets'
import { proposeOperation } from './operation-proposals'
import { PersonDecisionRequiredError } from './person-decision'
import type { AgentPrincipal } from './principal'
import { recordOperationCalled } from './telemetry'
import { PRODUCT_NAME } from '@/lib/brand'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'client_a', scopes: [], session }
const inProductAgent: AgentPrincipal = { actor: 'piloti', credential: 'turn', clientId: null, scopes: [], session }

const DELETED = 'Done: Delete a project.\n\ndeleted: true\n\nThis connection has no operation that undoes it.'

const ELICITS = { elicitation: { form: {} } }
const DELETE_P1 = { name: 'project-delete', arguments: { name: 'project-delete', input: { params: { id: 'p-1' } } } }

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-confirmation-spec')
  vi.mocked(callOperation).mockReset().mockResolvedValue({ status: 200, ok: true, body: { deleted: true } })
  vi.mocked(describeTargets).mockReset().mockResolvedValue([{ type: 'project', id: 'p-1', name: 'Haus Josef' }])
  vi.mocked(proposeOperation).mockReset().mockResolvedValue({ proposalId: 'prop_1', summary: 'Delete a project (id: p-1)' })
  vi.mocked(recordAuditEventAfterCommit).mockReset()
  vi.mocked(recordOperationCalled).mockReset()
  vi.mocked(isHandedOver).mockReset().mockResolvedValue(false)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

interface Rpc {
  result?: Record<string, unknown> & { content?: { text: string }[]; isError?: boolean; resultType?: string }
  error?: { code: number; message: string }
}

const handler = createAgentDoorHandler(() => undefined)

async function modernCall(
  principal: AgentPrincipal,
  call: { name: string; arguments: unknown },
  options: { capabilities?: Record<string, unknown>; extra?: Record<string, unknown> } = {},
): Promise<Rpc> {
  const { capabilities = ELICITS, extra = {} } = options
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': 'tools/call',
        'mcp-name': 'call-operation',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'call-operation',
          arguments: call.arguments,
          ...extra,
          _meta: {
            [PROTOCOL_VERSION_META_KEY]: '2026-07-28',
            [CLIENT_INFO_META_KEY]: { name: 'spec-client', version: '1.0.0' },
            [CLIENT_CAPABILITIES_META_KEY]: capabilities,
          },
        },
      }),
    }),
    { authInfo: { token: '', clientId: principal.clientId ?? '', scopes: [], extra: { principal } } },
  )
  return JSON.parse(await response.text()) as Rpc
}

async function legacyCall(principal: AgentPrincipal, call: { name: string; arguments: unknown }, tool = 'call-operation'): Promise<string> {
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'mcp-protocol-version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: call.arguments } }),
    }),
    { authInfo: { token: '', clientId: principal.clientId ?? '', scopes: [], extra: { principal } } },
  )
  return response.text()
}

const accept = (confirm: unknown) => ({ confirm: { action: 'accept', content: { confirm } } })

async function askFor(principal = outside, call = DELETE_P1) {
  const first = await modernCall(principal, call)
  return { first, state: first.result?.requestState as string }
}

describe('a client that declares elicitation, on a destructive write', () => {
  it('asks the person in plain English what will change, and runs nothing yet', async () => {
    const { first, state } = await askFor()
    expect(first.result?.resultType).toBe('input_required')
    const request = (first.result?.inputRequests as Record<string, { method: string; params: { message: string; requestedSchema: unknown } }>).confirm
    expect(request.method).toBe('elicitation/create')
    expect(request.params.message).toBe(
      `An agent connected to ${PRODUCT_NAME} wants to make this change as you: Delete a project (id: p-1). ` +
        'This affects project "Haus Josef". Nothing changes unless you confirm.',
    )
    expect(request.params.message).not.toContain('{')
    expect(request.params.requestedSchema).toMatchObject({ type: 'object', required: ['confirm'], properties: { confirm: { type: 'boolean' } } })
    expect(state).toMatch(/^v1\./)
    expect(callOperation).not.toHaveBeenCalled()
    expect(vi.mocked(recordOperationCalled).mock.calls[0][1]).toMatchObject({ operation: 'project-delete', decision: 'confirm' })
  })

  it('runs the call as the person on their yes, and records the decision as theirs, from elicitation', async () => {
    const { state } = await askFor()
    const second = await modernCall(outside, DELETE_P1, { extra: { inputResponses: accept(true), requestState: state } })
    expect(second.result?.isError).toBeUndefined()
    expect(second.result?.content?.[0].text).toBe(DELETED)
    expect(callOperation).toHaveBeenCalledTimes(1)
    expect(vi.mocked(callOperation).mock.calls[0][0].name).toBe('project-delete')
    expect(vi.mocked(callOperation).mock.calls[0][1]).toEqual({ params: { id: 'p-1' }, idempotencyKey: expect.stringMatching(/^confirmed-/) })
    expect(vi.mocked(callOperation).mock.calls[0][2]).toBe(session)
    expect(recordAuditEventAfterCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'agent.operation.decided',
        actor: { userId: 'user_1', email: 'a@example.test' },
        alsoTargets: [{ type: 'project', id: 'p-1' }],
        metadata: { operation: 'project-delete', decision: 'applied', decisionSource: 'elicitation', clientId: 'client_a' },
      }),
    )
    const ran = vi.mocked(recordOperationCalled).mock.calls.find(([, call]) => call.decision === 'run')
    expect(ran?.[0].decisionSource).toBe('elicitation')
  })

  it('records a yes the route then refused as failed, with the route’s own words for the agent', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 403, ok: false, body: { error: 'Only an owner deletes a project', code: 'forbidden' } })
    const { state } = await askFor()
    const second = await modernCall(outside, DELETE_P1, { extra: { inputResponses: accept(true), requestState: state } })
    expect(second.result?.isError).toBe(true)
    expect(second.result?.content?.[0].text).toContain('Only an owner deletes a project')
    expect(vi.mocked(recordAuditEventAfterCommit).mock.calls[0][0].metadata).toMatchObject({ decision: 'failed' })
  })

  it.each([
    ['declined', { confirm: { action: 'decline' } }],
    ['cancelled', { confirm: { action: 'cancel' } }],
    ['accepted unchecked', accept(false)],
    ['accepted with a string', accept('true')],
  ])('changes nothing when the person %s, and says so', async (_label, inputResponses) => {
    const { state } = await askFor()
    const second = await modernCall(outside, DELETE_P1, { extra: { inputResponses, requestState: state } })
    expect(second.result?.content?.[0].text).toBe(
      'Not allowed: the person did not confirm project-delete, so nothing was changed. Do not call it again unless they ask you to.',
    )
    expect(second.result).toMatchObject({ isError: true })
    expect(second.result).not.toHaveProperty('structuredContent')
    expect(callOperation).not.toHaveBeenCalled()
    expect(vi.mocked(recordAuditEventAfterCommit).mock.calls[0][0].metadata).toMatchObject({ decision: 'declined', decisionSource: 'elicitation' })
  })
})

describe('a write whose own check finds that the person decides it', () => {
  const MOVE = { name: 'label-add', arguments: { name: 'label-change', input: { act: 'add', params: { id: 'd-1' }, body: { label: 'Statik' } } } }
  const refusal = new PersonDecisionRequiredError('Moving this')
  const asksForThePerson = () =>
    vi.mocked(callOperation).mockResolvedValueOnce({ status: 403, ok: false, body: { error: refusal.message, code: refusal.code, details: refusal.details } })

  it('is put to the person with the reason, and runs on their yes', async () => {
    asksForThePerson()
    const { first, state } = await askFor(outside, MOVE)
    expect(first.result?.resultType).toBe('input_required')
    expect(JSON.stringify(first.result?.inputRequests)).toContain('Moving this needs your yes. An agent connected to')
    const second = await modernCall(outside, MOVE, { extra: { inputResponses: accept(true), requestState: state } })
    expect(second.result?.isError).toBeUndefined()
    expect(vi.mocked(callOperation).mock.calls[1]?.[4]).toMatchObject({ decisionSource: 'elicitation' })
  })

  it('runs nothing when the person says no', async () => {
    asksForThePerson()
    const { state } = await askFor(outside, MOVE)
    const second = await modernCall(outside, MOVE, { extra: { inputResponses: accept(false), requestState: state } })
    expect(second.result?.content?.[0].text).toContain('the person did not confirm')
    expect(callOperation).toHaveBeenCalledTimes(1)
  })

  it('stays refused, with the way to a yes, for a client that cannot ask', async () => {
    asksForThePerson()
    const only = await modernCall(outside, MOVE, { capabilities: {} })
    expect(only.result).toMatchObject({ resultType: 'complete', isError: true })
    expect(only.result?.content?.[0].text).toContain('decide it in the app')
  })
})

describe('what can be checked is checked before the person is asked', () => {
  const drawer = (confirmName: string) => ({
    name: 'drawer-delete',
    arguments: { name: 'drawer-delete', input: { params: { id: 'd-1' }, body: { confirmName } } },
  })

  it('refuses a wrong confirmation name as an error, and asks nobody', async () => {
    const first = await modernCall(outside, drawer('Plan'))
    expect(first.result?.resultType).toBe('complete')
    expect(first.result?.isError).toBe(true)
    expect(first.result?.content?.[0].text).toContain('The drawer is called "Plans", not "Plan".')
    expect(callOperation).not.toHaveBeenCalled()
    expect(vi.mocked(recordOperationCalled).mock.calls.map(([, call]) => call)).toEqual([
      expect.objectContaining({ operation: 'drawer-delete', decision: 'refused', status: 400 }),
    ])
  })

  it('asks the person when the name is right', async () => {
    expect((await modernCall(outside, drawer('Plans'))).result?.resultType).toBe('input_required')
  })
})

describe('an operation with variants is judged by the variant its input names', () => {
  const label = (act: string) => ({
    name: 'label-change',
    arguments: { name: 'label-change', input: { act, params: { id: 'd-1' }, ...(act === 'add' ? { body: { label: 'Statik' } } : {}) } },
  })

  it('runs a variant that is not destructive at once, though another variant of the operation is', async () => {
    const first = await modernCall(outside, label('add'))
    expect(first.result?.resultType).toBe('complete')
    expect(vi.mocked(callOperation).mock.calls[0]?.[0].name).toBe('label-add')
  })

  it('asks the person before a destructive variant, and runs that one route on their yes', async () => {
    const first = await modernCall(outside, label('remove'))
    expect(first.result?.resultType).toBe('input_required')
    expect(callOperation).not.toHaveBeenCalled()
    const state = first.result?.requestState as string
    const second = await modernCall(outside, label('remove'), { extra: { inputResponses: accept(true), requestState: state } })
    expect(second.result?.isError).toBeUndefined()
    expect(vi.mocked(callOperation).mock.calls[0]?.[0].name).toBe('label-remove')
    expect(vi.mocked(callOperation).mock.calls[0]?.[1]).toMatchObject({ params: { id: 'd-1' } })
  })

  it('describes the operation as destructive, the worst of its variants', async () => {
    const described = JSON.parse(await legacyCall(outside, { name: 'label-change', arguments: { name: 'label-change' } }, 'describe-operation')) as Rpc
    expect(described.result?.content?.[0].text).toMatch(/It (?:destroys|writes, destroys with)/)
  })
})

describe('what the answer can never do', () => {
  it('trusts no answer without the signed state: a bare yes is asked again', async () => {
    const forged = await modernCall(outside, DELETE_P1, { extra: { inputResponses: accept(true) } })
    expect(forged.result?.resultType).toBe('input_required')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it.each([
    ['answerPage 1', { params: { id: 'p-1' }, answerPage: 1 }],
    ['answerPage 2 with a key', { params: { id: 'p-1' }, answerPage: 2, idempotencyKey: 'k-1' }],
  ])('is not talked out of asking by a word of the door in the input: %s', async (_label, input) => {
    const first = await modernCall(outside, { name: 'project-delete', arguments: { name: 'project-delete', input } })
    expect(first.result?.resultType).toBe('input_required')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('refuses a call only the person decides from a client that cannot ask, whatever page it names', async () => {
    const call = { name: 'held-item-file', arguments: { name: 'held-item-file', input: { params: { id: 'p-1' }, body: { itemId: 'i-1' }, answerPage: 1 } } }
    const first = await modernCall(outside, call, { capabilities: {} })
    expect(first.result?.isError).toBe(true)
    expect(first.result?.content?.[0].text).toContain("runs only on the person's own yes")
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('gives one yes one key, so a client that sends the confirmed call again repeats nothing', async () => {
    const { state } = await askFor()
    for (let sent = 0; sent < 2; sent++) await modernCall(outside, DELETE_P1, { extra: { inputResponses: accept(true), requestState: state } })
    const { state: other } = await askFor()
    await modernCall(outside, DELETE_P1, { extra: { inputResponses: accept(true), requestState: other } })
    const keys = vi.mocked(callOperation).mock.calls.map(([, input]) => input.idempotencyKey)
    expect(keys[0]).toMatch(/^confirmed-/)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })

  it('refuses a tampered state before any handler runs', async () => {
    const { state } = await askFor()
    const [version, body, mac] = state.split('.')
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as { p: { input: { params: { id: string } } } }
    payload.p.input.params.id = 'p-2'
    const tampered = [version, Buffer.from(JSON.stringify(payload)).toString('base64url'), mac].join('.')
    const call = { name: 'project-delete', arguments: { name: 'project-delete', input: { params: { id: 'p-2' } } } }
    const second = await modernCall(outside, call, { extra: { inputResponses: accept(true), requestState: tampered } })
    expect(second.error?.message).toBe('Invalid or expired requestState')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('refuses a state minted for another person, or for another client of the same person', async () => {
    const { state } = await askFor()
    const colleague: AgentPrincipal = { ...outside, session: { ...session, userId: 'user_2' } }
    const otherClient: AgentPrincipal = { ...outside, clientId: 'client_b' }
    for (const principal of [colleague, otherClient]) {
      const second = await modernCall(principal, DELETE_P1, { extra: { inputResponses: accept(true), requestState: state } })
      expect(second.error?.message).toBe('Invalid or expired requestState')
    }
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('keeps a state through the move to a key of its own and a rotation of that key, and ends it with the key it was signed with', async () => {
    await expectKeysToRoll(
      async () => (await askFor()).state,
      async (state) => {
        const second = await modernCall(outside, DELETE_P1, { extra: { inputResponses: accept(true), requestState: state } })
        if (second.error) expect(second.error.message).toBe('Invalid or expired requestState')
        return !second.error
      },
    )
  })

  it('refuses a state past its time', async () => {
    const { state } = await askFor()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + (CONFIRMATION_TTL_SECONDS + 5) * 1000)
    const second = await modernCall(outside, DELETE_P1, { extra: { inputResponses: accept(true), requestState: state } })
    expect(second.error?.message).toBe('Invalid or expired requestState')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('runs nothing when the second round names a different call than the person confirmed', async () => {
    const { state } = await askFor()
    const other = { name: 'project-delete', arguments: { name: 'project-delete', input: { params: { id: 'p-2' } } } }
    const second = await modernCall(outside, other, { extra: { inputResponses: accept(true), requestState: state } })
    expect(second.result?.isError).toBe(true)
    expect(second.result?.content?.[0].text).toContain('for a different call, so nothing was changed')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('never offers a question for an operation the agent may not see: it stays unknown', async () => {
    const hidden = { name: 'project-folder-access-set', arguments: { name: 'project-folder-access-set', input: { params: { id: 'f-1' }, body: {} } } }
    const first = await modernCall(outside, hidden)
    expect(first.result?.resultType).toBe('complete')
    expect(first.result?.isError).toBe(true)
    expect(first.result?.content?.[0].text).toContain('Not found: no operation')
  })

  it('hands a malformed call to today’s path, whose validator refuses it, instead of asking about it', async () => {
    const bad = { name: 'project-delete', arguments: { name: 'project-delete', input: {} } }
    const first = await modernCall(outside, bad)
    expect(first.result?.resultType).toBe('complete')
    expect(first.result?.inputRequests).toBeUndefined()
    expect(vi.mocked(callOperation).mock.calls[0][1]).toEqual({})
  })
})

describe('everyone the feature does not reach is answered as before', () => {
  it('runs a destructive write at once for a client that does not declare elicitation', async () => {
    const first = await modernCall(outside, DELETE_P1, { capabilities: {} })
    expect(first.result?.content?.[0].text).toBe(DELETED)
    expect(callOperation).toHaveBeenCalledTimes(1)
    expect(recordAuditEventAfterCommit).not.toHaveBeenCalled()
  })

  it('runs a write that is not destructive at once, elicitation or not', async () => {
    const add = { name: 'project-member-add', arguments: { name: 'project-member-add', input: { params: { id: 'p-1' }, body: { userId: 'u', role: 'viewer' } } } }
    const first = await modernCall(outside, add)
    expect(first.result?.resultType).toBe('complete')
    expect(callOperation).toHaveBeenCalledTimes(1)
  })

  it('asks nothing when no signing key is configured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    const first = await modernCall(outside, DELETE_P1)
    expect(first.result?.content?.[0].text).toBe(DELETED)
  })

  it('answers a 2025-era call byte for byte as it did without the feature', async () => {
    const withKey = await legacyCall(outside, DELETE_P1)
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    const withoutKey = await legacyCall(outside, DELETE_P1)
    expect(withKey).toBe(withoutKey)
    expect(JSON.parse(withKey).result.content[0].text).toBe(DELETED)
    expect(callOperation).toHaveBeenCalledTimes(2)
  })

  it('keeps the in-product agent’s write a proposal, on either era, and never asks', async () => {
    const modern = await modernCall(inProductAgent, DELETE_P1)
    expect(modern.result?.resultType).toBe('complete')
    expect(modern.result?.structuredContent).toMatchObject({ decision: 'propose', proposalId: 'prop_1' })
    const legacy = JSON.parse(await legacyCall(inProductAgent, DELETE_P1)) as Rpc
    expect(legacy.result?.structuredContent).toMatchObject({ decision: 'propose', proposalId: 'prop_1' })
    expect(callOperation).not.toHaveBeenCalled()
  })
})

describe('a confirmation the person handed over', () => {
  const PUBLISH = { name: 'release-publish', arguments: { name: 'release-publish', input: { params: { id: 'r-1' } } } }

  it('asks as before while nothing is handed over', async () => {
    const { first } = await askFor(outside, PUBLISH)
    expect(first.result?.resultType).toBe('input_required')
    expect(isHandedOver).toHaveBeenCalledWith(session, 'knowledge_publish')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it.each([
    ['can', ELICITS],
    ['cannot', {}],
  ])('runs without asking for a client that %s ask, and records on whose behalf and through which client', async (_label, capabilities) => {
    vi.mocked(isHandedOver).mockResolvedValue(true)
    const { result } = await modernCall(outside, PUBLISH, { capabilities })
    expect(result?.isError).toBeUndefined()
    expect(callOperation).toHaveBeenCalledTimes(1)
    expect(vi.mocked(callOperation).mock.calls[0][4]).toMatchObject({ decisionSource: 'handed_over', clientId: 'client_a' })
    expect(recordAuditEventAfterCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'agent.operation.decided',
        actor: { userId: 'user_1', email: 'a@example.test' },
        metadata: { operation: 'release-publish', decision: 'applied', decisionSource: 'handed_over', clientId: 'client_a' },
      }),
    )
  })

  it('never reaches an operation that names no handover: deleting still asks', async () => {
    vi.mocked(isHandedOver).mockResolvedValue(true)
    const { first } = await askFor()
    expect(first.result?.resultType).toBe('input_required')
    expect(isHandedOver).not.toHaveBeenCalled()
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('asks for a call of the operation that is not among those handed over', async () => {
    vi.mocked(isHandedOver).mockResolvedValue(true)
    const { first } = await askFor(outside, { name: 'release-publish', arguments: { name: 'release-publish', input: { params: { id: 'kept' } } } })
    expect(first.result?.resultType).toBe('input_required')
    expect(isHandedOver).not.toHaveBeenCalled()
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('asks the person after all when the service leaves this one to them', async () => {
    vi.mocked(isHandedOver).mockResolvedValue(true)
    vi.mocked(callOperation).mockRejectedValueOnce(new PersonDecisionRequiredError('Giving the second review'))
    const { first } = await askFor(outside, PUBLISH)
    expect(first.result?.resultType).toBe('input_required')
    expect(callOperation).toHaveBeenCalledTimes(1)
    expect(recordAuditEventAfterCommit).not.toHaveBeenCalled()
  })

  it('does not overrule a no the person just gave', async () => {
    const { state } = await askFor(outside, PUBLISH)
    vi.mocked(isHandedOver).mockResolvedValue(true)
    const second = await modernCall(outside, PUBLISH, { extra: { inputResponses: { confirm: { action: 'decline' } }, requestState: state } })
    expect(second.result?.isError).toBe(true)
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('is offered in the real catalog for exactly these operations: adding one is a decision somebody reads', async () => {
    const real = await vi.importActual<typeof import('./catalog')>('./catalog')
    const handed = real.AGENT_OPERATIONS.filter((op) => op.handedOverAs)
    expect(Object.fromEntries(handed.map((op) => [op.name, op.handedOverAs]))).toEqual({
      'platform-model-defaults-update': 'fleet_settings',
      'platform-reasoning-efforts-update': 'fleet_settings',
      'platform-retrieval-settings-update': 'fleet_settings',
      'platform-knowledge-publish': 'knowledge_publish',
      'platform-knowledge-change-request-review': 'knowledge_approve',
      'platform-knowledge-change-request-decide': 'knowledge_approve',
    })
    const covers = (name: string, body: unknown) => handed.find((op) => op.name === name)?.handsOverOnlyWhen?.({ body })
    expect(covers('platform-knowledge-change-request-review', { decisions: [{ sourceChecked: true }] })).toBe(true)
    expect(covers('platform-knowledge-change-request-review', { decisions: [{ sourceChecked: false }] })).toBe(false)
    expect(covers('platform-knowledge-change-request-decide', { decision: 'approve' })).toBe(true)
    expect(covers('platform-knowledge-change-request-decide', { decision: 'reject' })).toBe(false)
    expect(covers('platform-knowledge-change-request-decide', { decision: 'approve', role: 'counsel' })).toBe(false)
    expect(handed.filter((op) => op.method === 'DELETE' || op.sensitivity)).toEqual([])
  })
})

describe('an operation that runs only on the person’s own yes', () => {
  const FILE_ITEM = {
    name: 'held-item-file',
    arguments: { name: 'held-item-file', input: { params: { id: 'p-1' }, body: { itemId: 'm 7' } } },
  }
  const LINK = 'https://app.example.test/app/projects/p-1/files/held/m%207'
  const REFUSAL =
    'Not allowed: held-item-file runs only on the person\'s own yes, and this client cannot ask them for it (MCP form elicitation), ' +
    `so nothing was changed. Give the person this link, where they decide it in ${PRODUCT_NAME} themselves: ${LINK} ` +
    'Do not call it again unless they ask you to.'

  beforeEach(() => {
    vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.example.test/callback')
  })

  function expectRefused(result: Rpc['result']) {
    expect(result?.isError).toBe(true)
    expect(result?.content?.[0].text).toBe(REFUSAL)
    expect(result).not.toHaveProperty('structuredContent')
    expect(callOperation).not.toHaveBeenCalled()
    expect(vi.mocked(recordOperationCalled).mock.calls.map(([, call]) => call)).toEqual([
      expect.objectContaining({ operation: 'held-item-file', decision: 'person_required', status: 403 }),
    ])
  }

  it('is refused, never run, for a 2025-era client, which cannot carry the question', async () => {
    expectRefused((JSON.parse(await legacyCall(outside, FILE_ITEM)) as Rpc).result)
  })

  it('is refused for a 2026-07-28 client that does not declare form elicitation, URL elicitation alone included', async () => {
    expectRefused((await modernCall(outside, FILE_ITEM, { capabilities: {} })).result)
    vi.mocked(recordOperationCalled).mockReset()
    expectRefused((await modernCall(outside, FILE_ITEM, { capabilities: { elicitation: { url: {} } } })).result)
  })

  it('is refused when no signing key exists to carry the question to a second round', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    expectRefused((await modernCall(outside, FILE_ITEM)).result)
  })

  it('refuses a second round that dropped the elicitation capability, whatever state it carries', async () => {
    const { state } = await askFor(outside, FILE_ITEM)
    vi.mocked(recordOperationCalled).mockReset()
    const second = await modernCall(outside, FILE_ITEM, { capabilities: {}, extra: { inputResponses: accept(true), requestState: state } })
    expectRefused(second.result)
  })

  it('refuses a decision that has no page of its own, such as applying a proposal, for a client that cannot ask', async () => {
    const call = { name: 'offer-apply', arguments: { name: 'offer-apply', input: { params: { id: 'p-1' } } } }
    for (const result of [(await modernCall(outside, call, { capabilities: {} })).result, (JSON.parse(await legacyCall(outside, call)) as Rpc).result]) {
      expect(result?.isError).toBe(true)
      expect(result?.content?.[0].text).toContain('offer-apply runs only on the person\'s own yes')
    }
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('names no link when the deployment pins no origin, and still changes nothing', async () => {
    vi.stubEnv('WORKOS_REDIRECT_URI', '')
    vi.stubEnv('NEXT_PUBLIC_WORKOS_REDIRECT_URI', '')
    const result = (await modernCall(outside, FILE_ITEM, { capabilities: {} })).result
    expect(result?.content?.[0].text).toContain(`so nothing was changed. The person decides it in ${PRODUCT_NAME} themselves.`)
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('is put to the person when the client can ask, though it is not destructive, and runs on their yes', async () => {
    const { first, state } = await askFor(outside, FILE_ITEM)
    expect(first.result?.resultType).toBe('input_required')
    expect(callOperation).not.toHaveBeenCalled()
    const second = await modernCall(outside, FILE_ITEM, { extra: { inputResponses: accept(true), requestState: state } })
    expect(second.result?.isError).toBeUndefined()
    expect(callOperation).toHaveBeenCalledTimes(1)
    expect(vi.mocked(recordAuditEventAfterCommit).mock.calls[0][0].metadata).toMatchObject({ decision: 'applied', decisionSource: 'elicitation' })
  })

  it('marks writes only in the real catalog: a read the agent runs would never reach the person', async () => {
    const real = await vi.importActual<typeof import('./catalog')>('./catalog')
    const marked = real.AGENT_OPERATIONS.filter((op) => op.requiresPersonConfirmation)
    expect(marked.filter((op) => annotationsOf(op).readOnlyHint).map((op) => op.name)).toEqual([])
  })
})
