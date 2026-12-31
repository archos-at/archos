/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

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
  const { FAKE_OPERATIONS, LABEL_CHANGE, LABEL_ROUTES, DIRECT_WRITE_OPERATION, fakeCatalog } = await import('./test-operations')
  return fakeCatalog([...FAKE_OPERATIONS, DIRECT_WRITE_OPERATION, ...LABEL_ROUTES], [LABEL_CHANGE])
})
vi.mock('./exposure.config', async (importOriginal) => {
  const { DIRECT_WRITE_EXPOSURE, withFakeExposure } = await import('./test-operations')
  const real = withFakeExposure(await importOriginal<typeof import('./exposure.config')>())
  return { ...real, EXPOSURE: { ...real.EXPOSURE, ...DIRECT_WRITE_EXPOSURE } }
})
vi.mock('./write-gate', () => ({ directWriteRefusal: vi.fn(async () => null) }))
vi.mock('./dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./dispatch')>()),
  callOperation: vi.fn(),
}))
vi.mock('./backend-operations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./backend-operations')>()),
  callBackendOperation: vi.fn(),
}))
vi.mock('./operation-proposals', () => ({ proposeOperation: vi.fn() }))
vi.mock('./operation-origin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./operation-origin')>()
  return { withConversationOrigin: vi.fn(actual.withConversationOrigin) }
})
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))
vi.mock('./conversation-audience', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./conversation-audience')>()),
  conversationAudienceOf: vi.fn(async () => null),
}))

import { z } from 'zod'
import { NEEDS_PERSON } from '@/lib/connectors/wire'
import { BACKEND_OPERATIONS, callBackendOperation } from './backend-operations'
import { OperationInputError, callOperation, validateOperationInput } from './dispatch'
import {
  RECORDS_META_KEY,
  MAX_SEARCH_QUERY_LENGTH,
  callOperationTool,
  describeOperation,
  inputSchemaOf,
  metaToolsFor,
  readOperationBody,
  runBackendOperation,
  searchOperations,
} from './discovery'
import { runRoute } from './discovery-call'
import { outlineSchemaOf } from './discovery-input-schema'
import { type AgentOperation } from './operation'
import { LABEL_CHANGE, LABEL_ROUTES } from './test-operations'
import { proposeOperation } from './operation-proposals'
import { RUN_PROPOSALS_SPENT } from './proposal-budget'
import { withConversationOrigin } from './operation-origin'
import type { AgentPrincipal } from './principal'
import { forReader } from './reader'
import { type McpCallContext, recordOperationCalled } from './telemetry'
import { directWriteRefusal } from './write-gate'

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
const person: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes: [] }
const inProduct: AgentPrincipal = { actor: 'piloti', credential: 'turn', session, clientId: null, scopes: [], conversationId: 'c_turn' }
const ctx = (principal: AgentPrincipal) => ({ principal })
const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/

interface Structured extends Record<string, unknown> {
  operations: { name: string }[]
  total: number
  next: string
  inputSchema: unknown
}

function recordsIn(result: { _meta?: Record<string, unknown> }): Record<string, unknown> | undefined {
  return result._meta?.[RECORDS_META_KEY] as Record<string, unknown> | undefined
}

function structured(result: { structuredContent?: unknown }): Structured {
  return result.structuredContent as Structured
}

function text(result: { content: unknown[] }): string {
  return (result.content[0] as { text: string }).text
}

beforeEach(() => {
  vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { projects: [] } })
  vi.mocked(proposeOperation).mockResolvedValue({ proposalId: 'prop_1', summary: 'Add Anna to Haus A' })
})

describe('search-operations', () => {
  const names = (result: { structuredContent?: unknown }) =>
    structured(result).operations.map((op) => op.name)

  it('ranks the operation that answers every word first', () => {
    const result = searchOperations(ctx(person), { query: 'add member project' })
    expect(names(result)[0]).toBe('project-member-add')
  })

  it('matches the first operation on a clear name lead even when several share the score', () => {
    const result = searchOperations(ctx(person), { query: 'list my projects' })
    expect(names(result)[0]).toBe('project-list')
    expect(structured(result).match).toMatchObject({ name: 'project-list' })
  })

  it('weighs the name above the summary above the description', () => {
    const result = searchOperations(ctx(person), { query: 'delete' })
    expect(names(result)[0]).toBe('project-delete')
  })

  it('never compiles the caller’s text as a regular expression (ReDoS)', () => {
    const result = searchOperations(ctx(person), { query: '^(a+)+$ project-(list|delete)' })
    expect(names(result)).toEqual(expect.arrayContaining(['project-delete', 'project-list']))
  })

  it('narrows by domain and lists a whole domain for an empty query', () => {
    const result = searchOperations(ctx(person), { query: '', domain: 'documents' })
    expect(names(result)).toEqual(['workspace-search', 'label-change', 'files-browse', 'dxf-measure'])
  })

  it('carries the annotations a client needs to choose', () => {
    const result = searchOperations(ctx(person), { query: 'project delete' })
    const hit = structured(result).operations.find((op) => op.name === 'project-delete')
    expect(hit).toMatchObject({ domain: 'projects', readOnly: false, destructive: true })
  })

  it('does not offer an operation the principal may not see', () => {
    expect(names(searchOperations(ctx(person), { query: 'folder access' }))).not.toContain('project-folder-access-set')
  })

  it('says a hidden operation would have answered, without naming it, when it outranks every hit', () => {
    const result = searchOperations(ctx(inProduct), { query: 'widen folder access' })
    expect(names(result)).not.toContain('project-folder-access-set')
    expect(structured(result).next).toMatch(/^What fits best is “.*”, and that is not offered to you/)
    expect(JSON.stringify(result)).not.toContain('project-folder-access-set')
    expect(structured(searchOperations(ctx(inProduct), { query: 'list projects' })).next).not.toMatch(/who may do what/)
  })

  it('says what to do when nothing matches', () => {
    const result = searchOperations(ctx(person), { query: 'zzz-qqxv' })
    expect(structured(result).total).toBe(0)
    expect(structured(result).next).toMatch(/report-missing-operation/)
  })

  it('respects the limit', () => {
    expect(names(searchOperations(ctx(person), { query: '', limit: 2 }))).toHaveLength(2)
  })

  it('ignores one-letter words, which match nearly every operation and rank nothing', () => {
    expect(structured(searchOperations(ctx(person), { query: '(a+)+$' })).total).toBe(0)
    expect(names(searchOperations(ctx(person), { query: 'a project delete' }))[0]).toBe('project-delete')
  })

  it('refuses a query longer than a search', () => {
    const result = searchOperations(ctx(person), { query: 'project '.repeat(MAX_SEARCH_QUERY_LENGTH) })
    expect(result.isError).toBe(true)
  })

  it('never offers the platform domain on the office door, to anyone, and refuses it when named', () => {
    for (const caller of [inProduct, person]) {
      const domains = (metaToolsFor(caller)['search-operations']!.inputSchema as { properties: { domain: { enum: string[] } } })
        .properties.domain.enum
      expect(domains).not.toContain('platform')
      expect(searchOperations(ctx(caller), { query: '', domain: 'platform' }).isError).toBe(true)
    }
  })

  it('never finds a withheld operation, nor hints at one', () => {
    const found = text(searchOperations(ctx(person), { query: 'web search', limit: 50 }))
    expect(found).not.toContain('organization-web-search-set')
    expect(found).not.toContain('not offered to you')
  })

  it('answers a table of names, what each does to the workspace, and one line on it', () => {
    const said = text(searchOperations(ctx(person), { query: 'add a person to a project', limit: 2 }))
    expect(said).toMatch(/^2 of \d+ operations match, best first\.\n(All rows: area projects\.\n)?\nname \| effect \| call with \| what it does \| input/)
    expect(said).toMatch(/^project-member-add \| writes \| change-operation \| Add a person to a project \| projectId, userId, role/m)
  })
})

const schemaOf = (name: string) =>
  structured(describeOperation(ctx(person), { name })).inputSchema as { properties: Record<string, unknown> }

describe('describe-operation', () => {
  it('returns one flat input schema from params, query and body', () => {
    const result = describeOperation(ctx(person), { name: 'project-member-add' })
    expect(structured(result)).toMatchObject({
      name: 'project-member-add',
      sensitivity: null,
      annotations: { readOnlyHint: false, destructiveHint: false },
      inputSchema: {
        type: 'object',
        required: ['projectId', 'userId', 'role'],
        properties: { projectId: { type: 'string' }, userId: { type: 'string' }, role: { type: 'string', enum: ['viewer', 'editor'] } },
        additionalProperties: false,
      },
    })
  })

  it('treats a hidden operation as unknown', () => {
    expect(describeOperation(ctx(person), { name: 'project-folder-access-set' }).isError).toBe(true)
  })
})

describe('an operation the in-product agent writes directly (ADR-0221)', () => {
  const turn: AgentPrincipal = {
    ...inProduct,
    conversationId: 's_turn',
    answerMessageId: '5a5a5a5a-0000-4000-8000-000000000001',
  }
  const delegate = { name: 'task-delegate', input: { params: { id: 'p1' }, body: { goal: 'Check the escape routes' } } }

  it('runs when called by name, directly when the agent writes it directly, past the write gate and with the turn', async () => {
    const result = await callOperationTool(ctx(turn), delegate)

    expect(proposeOperation).not.toHaveBeenCalled()
    expect(directWriteRefusal).toHaveBeenCalledWith(turn, expect.objectContaining({ name: 'task-delegate' }), delegate.input)
    expect(callOperation).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'task-delegate' }),
      expect.anything(),
      session,
      'agent',
      expect.objectContaining({ turn: { conversationId: 's_turn', answerMessageId: turn.answerMessageId, focus: null, kind: null } }),
    )
    expect(result.isError).toBeUndefined()
  })

  it('keeps the whole structured answer for the agent’s presenter, and for a program, and for no one else', async () => {
    const body = { rows: 'x'.repeat(80_000) }
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body })
    const read = async (reader: McpCallContext) => forReader(reader, await callOperationTool(reader, delegate))

    expect((await read(ctx(turn))).structuredContent).toEqual(body)
    expect((await read({ ...ctx(person), codeRun: true })).structuredContent).toEqual(body)
    expect(await read(ctx(person))).not.toHaveProperty('structuredContent')
    expect(text(await read(ctx(turn)))).toBe(text(await read(ctx(person))))
  })

  it('puts the write an answer prepared before the person at once, for the in-product agent only', async () => {
    const adding = { params: { id: 'p1' }, body: { userId: 'u2', role: 'viewer' } }
    const preview: AgentOperation = {
      name: 'project-list',
      domain: 'projects',
      summary: 'Preview',
      description: 'Works out a change',
      method: 'GET',
      path: '/api/projects',
      load: async () => ({}),
      readOnly: true,
      preparesWrite: (answer) => ((answer as { changes: number }).changes > 0 ? { operation: 'project-member-add', input: adding, summary: 'Ben sieht mit' } : null),
    }
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { changes: 2 } })

    const forAgent = await runRoute(ctx(turn), preview, {})
    expect(recordsIn(forAgent)?.proposal).toMatchObject({ id: 'prop_1', operation: 'project-member-add', input: { params: adding.params } })
    expect(recordsIn(forAgent)?.evidence).toBe((forAgent.content[0] as { text: string }).text)
    expect(proposeOperation).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Ben sieht mit' }))
    expect(forAgent.content.map((part) => (part as { text: string }).text).join(' ')).toContain('Waits for the person')

    vi.mocked(proposeOperation).mockClear()
    await runRoute(ctx(person), preview, {})
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { changes: 0 } })
    await runRoute(ctx(turn), preview, {})
    expect(proposeOperation).not.toHaveBeenCalled()
  })

  it('files a proposal under the operation’s own name, which its card is drawn by, whatever name it was called as', async () => {
    const op: AgentOperation = {
      name: 'project-member-add',
      domain: 'projects',
      summary: 'Add a member',
      description: 'Adds a member',
      method: 'POST',
      path: '/api/projects/[id]/members',
      params: z.object({ id: z.string() }),
      load: async () => ({}),
      personDecides: true,
    }
    const asked = await runRoute(ctx(turn), op, { params: { id: 'p1' } }, { calledAs: 'project-change act: member-add' })
    expect(recordsIn(asked)?.proposal).toMatchObject({ operation: 'project-member-add' })
  })

  it('turns a direct write the route refuses as another’s work (403 not-agent-own) into a proposal the person decides, for the in-product agent only', async () => {
    const othersDraft = { status: 403, ok: false, body: { error: 'not yours', code: 'FORBIDDEN', details: { op: 'update', reason: 'not-agent-own' } } }
    vi.mocked(callOperation).mockResolvedValue(othersDraft)

    const forAgent = await callOperationTool(ctx(turn), delegate)

    expect(proposeOperation).toHaveBeenCalledWith({
      principal: turn,
      op: expect.objectContaining({ name: 'task-delegate' }),
      input: expect.objectContaining({ params: delegate.input.params }),
    })
    expect(structured(forAgent)).toMatchObject({ decision: 'propose', proposalId: 'prop_1', operation: 'task-delegate' })
    expect(recordOperationCalled).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ decision: 'propose', status: 202 }))

    vi.mocked(proposeOperation).mockClear()
    const forOutsider = await callOperationTool(ctx(person), delegate)

    expect(proposeOperation).not.toHaveBeenCalled()
    expect(forOutsider.isError).toBe(true)
  })

  it('files a direct write the route wants a yes for (403 needs-person) under the words the route gave, for the in-product agent only', async () => {
    const summary = 'Create a page in Notion (title: Protokoll)'
    const asks = { status: 403, ok: false, body: { error: 'needs a yes', code: 'FORBIDDEN', details: { reason: NEEDS_PERSON, summary } } }
    vi.mocked(callOperation).mockResolvedValue(asks)

    const forAgent = await callOperationTool(ctx(turn), delegate)

    expect(proposeOperation).toHaveBeenCalledWith(expect.objectContaining({ principal: turn, summary }))
    expect(structured(forAgent)).toMatchObject({ decision: 'propose', proposalId: 'prop_1' })

    vi.mocked(proposeOperation).mockClear()
    expect((await callOperationTool(ctx(person), delegate)).isError).toBe(true)
    const wordless = { ...asks, body: { ...asks.body, details: { reason: NEEDS_PERSON } } }
    vi.mocked(callOperation).mockResolvedValue(wordless)
    expect((await callOperationTool(ctx(turn), delegate)).isError).toBe(true)
    expect(proposeOperation).not.toHaveBeenCalled()
  })

  it('names the route itself in the card of a merged call, since the chat draws a card by its route', async () => {
    const asks = { status: 403, ok: false, body: { error: 'needs a yes', code: 'FORBIDDEN', details: { reason: NEEDS_PERSON, summary: 'Add a label' } } }
    vi.mocked(callOperation).mockResolvedValue(asks)

    const answer = await callOperationTool(ctx(turn), { name: 'label-change', input: { act: 'add', params: { id: 'doc_1' }, body: { label: 'A' } } })

    expect(structured(answer)).toMatchObject({ operation: 'label-change' })
    expect(recordsIn(answer)).toMatchObject({ proposal: { id: 'prop_1', operation: 'label-add', awaited: false } })
  })

  it('files one proposal for one idempotencyKey, also when the call is repeated', async () => {
    const othersDraft = { status: 403, ok: false, body: { error: 'not yours', code: 'FORBIDDEN', details: { op: 'update', reason: 'not-agent-own' } } }
    vi.mocked(callOperation).mockResolvedValue(othersDraft)
    const inRun: AgentPrincipal = { ...turn, runProposals: { left: 1 } }
    const keyed = { ...delegate, input: { ...delegate.input, idempotencyKey: 'one-proposal' } }

    const first = await callOperationTool(ctx(inRun), keyed)
    const again = await callOperationTool(ctx(inRun), keyed)

    expect(proposeOperation).toHaveBeenCalledTimes(1)
    expect(structured(again)).toEqual(structured(first))
    expect(text(again)).toContain('Proposed before under this key')
    expect(inRun.runProposals?.left).toBe(0)
  })

  it('files no more proposals than a script run has left, from its header or its own budget', async () => {
    const othersDraft = { status: 403, ok: false, body: { error: 'not yours', code: 'FORBIDDEN', details: { op: 'update', reason: 'not-agent-own' } } }
    vi.mocked(callOperation).mockResolvedValue(othersDraft)
    const inRun: AgentPrincipal = { ...turn, runProposals: { left: 1 } }

    expect(structured(await callOperationTool(ctx(inRun), delegate))).toMatchObject({ decision: 'propose' })
    const spent = await callOperationTool(ctx(inRun), delegate)

    expect(spent.isError).toBe(true)
    expect(text(spent)).toBe(`Not run: ${RUN_PROPOSALS_SPENT}`)
    expect(proposeOperation).toHaveBeenCalledTimes(1)

    const script = { ...ctx(turn), proposals: { left: 0 } }
    expect(text(await callOperationTool(script, delegate))).toBe(`Not run: ${RUN_PROPOSALS_SPENT}`)
    expect(proposeOperation).toHaveBeenCalledTimes(1)
  })

  it('runs nothing the write gate refuses, and says why', async () => {
    vi.mocked(directWriteRefusal).mockResolvedValueOnce('Not possible: restricted.')

    const result = await callOperationTool(ctx(turn), delegate)

    expect(callOperation).not.toHaveBeenCalled()
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('Not possible: restricted.')
  })
})

describe('call-operation', () => {
  it('runs the operation as the person through the dispatcher', async () => {
    const result = await callOperationTool(ctx(person), {
      name: 'project-member-add',
      input: { params: { id: 'p1' }, body: { userId: 'u2', role: 'viewer' } },
    })
    expect(callOperation).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'project-member-add' }),
      { params: { id: 'p1' }, body: { userId: 'u2', role: 'viewer' } },
      session,
      'agent',
      { decisionSource: undefined, clientId: 'c', door: 'mcp', sessionSource: 'mcp', ownShelfReadable: true },
    )
    expect(result.isError).toBeUndefined()
    expect(structured(result)).toEqual({ projects: [] })
    expect(recordOperationCalled).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: 'project-member-add', domain: 'projects', decision: 'run', status: 200 }),
    )
  })

  it('returns a route refusal as an error with the route\'s own message', async () => {
    vi.mocked(callOperation).mockResolvedValue({
      status: 403,
      ok: false,
      body: { error: 'You need project:members:write', code: 'FORBIDDEN' },
    })
    const result = await callOperationTool(ctx(person), { name: 'project-list' })
    expect(result.isError).toBe(true)
    expect(text(result)).toBe('Not allowed: You need project:members:write')
  })

  it('says in one line what does not fit, and prints no schema', async () => {
    vi.mocked(callOperation).mockImplementation(async (op, input) => {
      validateOperationInput(op, input)
      return { status: 200, ok: true, body: {} }
    })
    const result = await callOperationTool(ctx(person), {
      name: 'project-member-add',
      input: { params: { id: 'p1' }, body: { userId: 'u2', role: 'owner' } },
    })
    expect(result.isError).toBe(true)
    expect(text(result)).toBe('Not run: project-member-add takes one of viewer, editor for "role", not "owner".')
  })

  it('proposes instead of running a write for the in-product agent', async () => {
    const result = await callOperationTool(ctx(inProduct), {
      name: 'project-member-add',
      input: { params: { id: 'p1' }, body: { userId: 'u2', role: 'viewer' } },
    })
    expect(callOperation).not.toHaveBeenCalled()
    expect(proposeOperation).toHaveBeenCalledWith({
      principal: inProduct,
      op: expect.objectContaining({ name: 'project-member-add' }),
      input: expect.objectContaining({ params: { id: 'p1' } }),
    })
    expect(structured(result)).toEqual({
      decision: 'propose',
      proposalId: 'prop_1',
      summary: 'Add Anna to Haus A',
      operation: 'project-member-add',
    })
    expect(result.content).toEqual([{ type: 'text', text: 'Waits for the person: Add Anna to Haus A (proposal prop_1). Nothing has changed yet.' }])
    expect(recordOperationCalled).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ decision: 'propose', status: 202 }),
    )
  })

  it('runs what withConversationOrigin stamps with the turn’s conversation, on both direct paths', async () => {
    const inChat: AgentPrincipal = { ...person, conversationId: 's_turn' }
    const stamped = { params: {}, query: { stamped: true } }
    vi.mocked(withConversationOrigin).mockReturnValueOnce(stamped).mockReturnValueOnce(stamped)

    await callOperationTool(ctx(inChat), { name: 'project-list', input: { query: {} } })
    await readOperationBody(ctx(inChat), 'project-list', { query: {} })

    expect(withConversationOrigin).toHaveBeenNthCalledWith(1, expect.objectContaining({ name: 'project-list' }), { query: {} }, 's_turn')
    expect(withConversationOrigin).toHaveBeenNthCalledWith(2, expect.objectContaining({ name: 'project-list' }), { query: {} }, 's_turn')
    expect(vi.mocked(callOperation).mock.calls.map((call) => call[1])).toEqual([stamped, stamped])
  })

  describe('readOperationBody', () => {
    it('answers a refusal, not an exception, when the input is wrong, and records the read', async () => {
      vi.mocked(callOperation).mockRejectedValue(new OperationInputError('query.nameContains is too long'))

      const read = await readOperationBody(ctx(inProduct), 'project-list', { query: { nameContains: 'x'.repeat(300) } })

      expect(read).toEqual({ refusal: expect.stringContaining('query.nameContains is too long'), status: 400 })
      expect(recordOperationCalled).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ operation: 'project-list', decision: 'run', status: 400 }),
      )
    })

    it('answers a refusal for anything else that throws', async () => {
      vi.mocked(callOperation).mockRejectedValue(new Error('boom'))
      vi.spyOn(console, 'error').mockImplementation(() => {})

      await expect(readOperationBody(ctx(inProduct), 'project-list', {})).resolves.toEqual({
        refusal: 'Failed on our side: project-list did not answer. Nothing was changed.',
        status: 500,
      })
    })
  })

  it('refuses a hidden operation as unknown and records the refusal', async () => {
    const result = await callOperationTool(ctx(person), { name: 'project-folder-access-set', input: { params: { id: 'f' }, body: { role: 'x' } } })
    expect(result.isError).toBe(true)
    expect(callOperation).not.toHaveBeenCalled()
    expect(recordOperationCalled).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ decision: 'refused', status: 404 }),
    )
  })

  it('records an unknown name as null: it is the agent\'s own text (L9)', async () => {
    await callOperationTool(ctx(person), { name: 'Anna Huber anrufen', input: {} })
    expect(recordOperationCalled).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: null, domain: null, decision: 'refused', status: 404 }),
    )
    expect(JSON.stringify(vi.mocked(recordOperationCalled).mock.calls)).not.toContain('Anna Huber')
  })

  it('offers ifMatch only on an operation whose route reads the header', () => {
    const write = (extra: Partial<AgentOperation>): AgentOperation => ({
      name: `profile-write-${Object.keys(extra).length}`,
      domain: 'projects',
      summary: 'Write a profile',
      description: 'A write whose route may or may not read If-Match.',
      method: 'PUT',
      path: '/api/projects/[id]/profile',
      load: async () => ({}),
      ...extra,
    })
    expect(inputSchemaOf(write({ ifMatchHeader: true })).properties).toHaveProperty('ifMatch')
    expect(inputSchemaOf(write({})).properties).not.toHaveProperty('ifMatch')
    expect(schemaOf('project-member-add').properties).not.toHaveProperty('ifMatch')
  })

  it('requires a query only when dispatch would refuse it absent: one of optional fields alone may be left out (coverage-get)', () => {
    const read = (query: z.ZodType): AgentOperation => ({
      name: `read-${Math.random().toString(36).slice(2)}`,
      domain: 'knowledge',
      summary: 'Read something',
      description: 'A read with a query.',
      method: 'GET',
      path: '/api/base-knowledge/coverage',
      query: query as AgentOperation['query'],
      load: async () => ({}),
    })
    const optional = read(z.object({ countryId: z.string().optional() }).strict())
    expect(inputSchemaOf(optional).required ?? []).not.toContain('query')
    expect(() => validateOperationInput(optional, {})).not.toThrow()
    const needed = read(z.object({ countryId: z.string() }).strict())
    expect(inputSchemaOf(needed).required).toContain('query')
    expect(() => validateOperationInput(needed, {})).toThrow(OperationInputError)
  })

  it('refuses an oversized answer and says how to narrow it', async () => {
    vi.mocked(callOperation).mockResolvedValueOnce({
      status: 200,
      ok: true,
      body: { oversized: true, contentType: 'application/json', bytes: 9 * 1024 * 1024 },
    })
    const result = await callOperationTool(ctx(person), { name: 'project-list' })
    expect(result.isError).toBe(true)
    expect(text(result)).toMatch(/was not read\. Ask for less/)
  })

  it('pages a large answer between rows, and reads the page the call names', async () => {
    const body = Array.from({ length: 900 }, (_, at) => ({ id: `p-${at}`, name: `${'words '.repeat(10)}${at}`, siteAddress: `Street ${at}` }))
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body })
    const first = text(await callOperationTool(ctx(person), { name: 'project-list' }))
    expect(first.length).toBeLessThanOrEqual(20_000)
    expect(first).toMatch(/^More: read-operation \{"name":"project-list","input":\{"answerPage":2\}\}$/m)
    const second = text(await callOperationTool(ctx(person), { name: 'project-list', input: { answerPage: 2 } }))
    expect(second).toMatch(/^Page 2 of \d+ of this answer\.$/m)
    expect(vi.mocked(callOperation).mock.calls.at(-1)?.[1]).toEqual({})
  })

  it('refuses a page that is no page, and never runs a change again to page its answer', async () => {
    expect((await callOperationTool(ctx(person), { name: 'project-list', input: { answerPage: 0 } })).isError).toBe(true)
    const add = { name: 'project-member-add', input: { params: { id: 'p' }, body: { userId: 'u', role: 'viewer' }, answerPage: 2 } }
    const result = await callOperationTool(ctx(person), add)
    expect(text(result)).toContain('so it was not run again')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('wraps a non-object body so structuredContent stays an object', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: [1, 2] })
    const result = await callOperationTool(ctx(person), { name: 'project-list' })
    expect(structured(result)).toEqual({ result: [1, 2] })
  })

  it('declares sources in the answer of an operation that answers with them, and the versionDate only as stated', () => {
    vi.stubEnv('CODE_RUNNER_URL', 'https://runner.example.test')
    const law = structured(describeOperation(ctx(person), { name: 'law-lookup' }))
    expect(law.answer).toMatch(/^Text to read\./)
    expect(law.answer).toMatch(/script-run call resolves to \{ result, sources \}/)
    expect(law.description).not.toMatch(/versionDate, url/)
    expect(law.description).toMatch(/sources.*records|records/)
  })
})

describe('call-operation with a file in the answer', () => {
  const base64 = Buffer.from('%PDF-1.7 fake bytes').toString('base64')

  it('returns a binary body as an embedded resource and keeps base64 out of the text', async () => {
    vi.mocked(callOperation).mockResolvedValue({
      status: 200,
      ok: true,
      body: { binary: true, contentType: 'application/pdf; charset=binary', bytes: 19, filename: 'Grundriss EG.pdf', base64 },
    })
    const result = await callOperationTool(ctx(person), { name: 'project-list' })
    expect(result.isError).toBeUndefined()
    expect(result.content).toEqual([
      { type: 'text', text: expect.stringContaining('"Grundriss EG.pdf", application/pdf, 19 bytes') },
      {
        type: 'resource',
        resource: { uri: 'workspace://operation/project-list/Grundriss%20EG.pdf', mimeType: 'application/pdf', blob: base64 },
      },
    ])
    expect(text(result)).not.toContain(base64)
    expect(result.structuredContent).toBeUndefined()
  })

  it('says how to read a file that was too large, and sends nothing', async () => {
    vi.mocked(callOperation).mockResolvedValue({
      status: 200,
      ok: true,
      body: { binary: true, contentType: 'application/pdf', bytes: 12 * 1024 * 1024, tooLarge: true },
    })
    const result = await callOperationTool(ctx(person), { name: 'project-list' })
    expect(result.content).toHaveLength(1)
    expect(text(result)).toMatch(/12\.0 MiB/)
    expect(text(result)).toMatch(/5\.0 MiB/)
    expect(text(result)).toMatch(/passage reader/)
    expect(result.structuredContent).toBeUndefined()
  })

  it('hands a redirect on as a resource link that expires, and does not follow it', async () => {
    vi.mocked(callOperation).mockResolvedValue({
      status: 302,
      ok: true,
      body: { redirect: true, location: 'https://store.test/obj?X-Amz-Signature=abc' },
    })
    const result = await callOperationTool(ctx(person), { name: 'project-list' })
    expect(result.isError).toBeUndefined()
    expect(result.content[1]).toMatchObject({ type: 'resource_link', uri: 'https://store.test/obj?X-Amz-Signature=abc', name: 'project-list' })
    expect(text(result)).toMatch(/expires/)
  })
})

describe('the Python agent’s read tools', () => {
  const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'

  it('are found by search, beside the catalog, with a domain each', () => {
    const result = searchOperations(ctx(person), { query: 'knowledge search' })
    expect(structured(result).operations[0]).toMatchObject({
      name: 'knowledge-search',
      domain: 'knowledge',
      readOnly: true,
      destructive: false,
    })
    expect(structured(searchOperations(ctx(person), { query: '', domain: 'bim' })).operations.map((op) => op.name)).toEqual(
      expect.arrayContaining(['ifc-measure']),
    )
  })

  it('decide their envelope with the caller’s kind, from its door: external for an MCP client and a script', async () => {
    vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { tool: 'knowledge_search', result: 'a passage' } })
    const script: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: null, scopes: [] }
    for (const [caller, kind] of [[person, 'external'], [script, 'external']] as const) {
      vi.mocked(callBackendOperation).mockClear()
      await callOperationTool(ctx(caller), { name: 'knowledge-search', input: { projectId: PROJECT, query: 'Stellplätze' } })
      expect(vi.mocked(callBackendOperation).mock.calls[0]?.[3], caller.actor + String(caller.clientId)).toEqual({
        projectId: PROJECT,
        kind,
        traceparent: expect.stringMatching(TRACEPARENT),
      })
    }
  })

  it('are called through callBackendOperation as the person, with the project', async () => {
    vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { tool: 'knowledge_search', result: 'a passage' } })
    const result = await callOperationTool(ctx(person), {
      name: 'knowledge-search',
      input: { projectId: PROJECT, query: 'Stellplätze' },
    })
    expect(callBackendOperation).toHaveBeenCalledWith(
      'knowledge-search',
      { projectId: PROJECT, query: 'Stellplätze' },
      session,
      { projectId: PROJECT, kind: 'external', traceparent: expect.stringMatching(TRACEPARENT) },
    )
    expect(callOperation).not.toHaveBeenCalled()
    expect(recordsIn(result)).toEqual({ sources: [] })
    expect(result.structuredContent).toBeUndefined()
    expect(text(result)).toBe('a passage')
    expect(recordOperationCalled).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: 'knowledge-search', domain: 'knowledge', decision: 'run', status: 200 }),
    )
    const forwarded = vi.mocked(callBackendOperation).mock.calls[0]?.[3]?.traceparent
    const recorded = vi.mocked(recordOperationCalled).mock.calls.at(-1)?.[1].trace
    expect(forwarded).toBe(`00-${recorded?.traceId}-${recorded?.spanId}-01`)
  })

  it('forward the in-product agent’s own signed turn', async () => {
    vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: 'a passage' } })
    const signedTurn = { envelope: { header: 'env', signature: 'sig' }, decision: { header: 'dec', signature: 'dsig' } }
    const agent: AgentPrincipal = { ...inProduct, projectId: PROJECT, signedTurn }
    const op = BACKEND_OPERATIONS.find((candidate) => candidate.name === 'knowledge-search')!

    await runBackendOperation(ctx(agent), op, { projectId: PROJECT, query: 'Stellplätze' })

    expect(vi.mocked(callBackendOperation).mock.calls[0]?.[3]).toEqual({
      projectId: PROJECT,
      kind: 'chat',
      traceparent: expect.stringMatching(TRACEPARENT),
      turn: { signed: signedTurn, projectId: PROJECT },
      licensedText: true,
    })
  })

  describe('law-lookup, which every client reads through the door (one-client step 4)', () => {
    const SOURCE = {
      citation: '§ 63 BO für Wien',
      title: 'Bauordnung für Wien',
      locus: '§ 63 Abs. 1',
      versionDate: '2025-06-30',
      url: 'https://www.ris.bka.gv.at/x',
      text: 'Die Bauwerber haben …',
    }
    const ANSWER = 'Found 1 passage in 1 document, best first:\n\n## BO für Wien\n\n### [1] § 63 · `§ 63 BO für Wien`'

    it('answers one text to read and files its sources out of the model’s sight, alike for a person’s token and a turn', async () => {
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { tool: 'law_lookup', result: ANSWER, sources: [SOURCE] } })
      const signedTurn = { envelope: { header: 'env', signature: 'sig' }, decision: { header: 'dec', signature: 'dsig' } }
      const agent: AgentPrincipal = { ...inProduct, projectId: PROJECT, signedTurn }
      const input = { name: 'law-lookup', input: { instrument: 'BO für Wien', provisions: ['§ 63'] } }

      const asPerson = await callOperationTool(ctx(person), input)
      const asTurn = await callOperationTool(ctx(agent), input)

      expect(asPerson.isError).toBeFalsy()
      expect(text(asPerson)).toBe(ANSWER)
      expect(asPerson.structuredContent).toBeUndefined()
      expect(recordsIn(asPerson)).toEqual({ sources: [SOURCE] })
      expect(asTurn).toEqual(asPerson)
    })

    it('keeps the sources when the text runs over a page', async () => {
      const long = 'a line of the law\n'.repeat(4_000)
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: long, sources: [SOURCE] } })

      const result = await callOperationTool(ctx(person), { name: 'law-lookup', input: { instrument: 'BO für Wien', provisions: ['§ 63'] } })

      expect(text(result).length).toBeLessThanOrEqual(50_000)
      expect(text(result)).toMatch(/^More: read-operation \{"name":"law-lookup","input":\{"instrument":"BO für Wien","provisions":\["§ 63"\],"answerPage":2\}\}$/m)
      expect(recordsIn(result)).toEqual({ sources: [SOURCE] })
    })

    it('answers a miss with its text and no sources', async () => {
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: 'No RIS passage answered.', sources: [] } })

      const result = await callOperationTool(ctx(person), { name: 'law-lookup', input: { instrument: 'BO für Wien', provisions: ['§ 63'] } })

      expect(recordsIn(result)).toEqual({ sources: [] })
    })
  })

  describe('knowledge-search, whose licensed text only a signed turn decision lets through (one-client step 4)', () => {
    const signedTurn = { envelope: { header: 'env', signature: 'sig' }, decision: { header: 'dec', signature: 'dsig' } }
    const input = { name: 'knowledge-search', input: { projectId: PROJECT, query: 'Durchgangsbreite' } }

    it('asks the backend for licensed text only on a turn credential that carries its signed decision', async () => {
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: 'x', sources: [] } })
      const turn: AgentPrincipal = { ...inProduct, projectId: PROJECT, signedTurn }

      await callOperationTool(ctx(turn), input)
      await callOperationTool(ctx({ ...turn, signedTurn: { envelope: signedTurn.envelope, decision: null } }), input)
      await callOperationTool(ctx(person), input)

      expect(vi.mocked(callBackendOperation).mock.calls.map((call) => call[3].licensedText)).toEqual([true, undefined, undefined])
    })

    it('files its hits as records for every client, and how the search ran only for a signed turn', async () => {
      const source = { citation: 'OIB 2 3.5', title: 'OIB-Richtlinie 2', text: 'Fluchtwege …' }
      const spans = [{ name: 'retrieve.knowledge_search', input: { query: 'x' }, output: { picks: 1 } }]
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: 'hit', sources: [source], spans, collections: ['s_office'], file_access: [['Plan.pdf', 'held']] } })

      const asPerson = await callOperationTool(ctx(person), input)
      const asTurn = await callOperationTool(ctx({ ...inProduct, projectId: PROJECT, signedTurn }), input)

      expect(asTurn.content).toEqual(asPerson.content)
      expect(recordsIn(asPerson)).toEqual({ sources: [source] })
      expect(recordsIn(asTurn)).toEqual({ sources: [source], spans, collections: ['s_office'], file_access: [['Plan.pdf', 'held']] })
    })

    it('resolves a script’s call to the text and its passages, without how the search ran', async () => {
      const source = { citation: 'OIB 2 3.5', title: 'OIB-Richtlinie 2', text: 'Fluchtwege …' }
      const body = { result: 'hit', sources: [source], spans: [{ name: 'retrieve.knowledge_search' }], collections: ['s_office'] }
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body })

      const inScript = await callOperationTool({ ...ctx(person), codeRun: true }, input)

      expect(inScript.structuredContent).toEqual({ result: 'hit', sources: [source] })
    })

    it('hands an outside agent’s base search its passages as source records, even when the text runs over a page', async () => {
      const source = {
        citation: 'oib-rl-2-2023-text-80c174ce27a0.pdf, p.21',
        title: 'OIB-Richtlinie 2, Ausgabe Mai 2023',
        locus: '7.8.13',
        page: 21,
        documentId: 'acce46f6-e1fc-597a-b511-cca04f8500b7',
        text: 'Die Fluchtweglänge …',
      }
      const long = `Found 25 passages:\n${'a passage\n'.repeat(8_000)}`
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { tool: 'knowledge_search', result: long, sources: [source] } })

      const answer = await callOperationTool(ctx(person), {
        name: 'knowledge-search',
        input: { query: '7.8.13 Versammlungsstätten', shelf: 'base', excerpts: 1 },
      })

      expect(answer.isError).toBeFalsy()
      expect(recordsIn(answer)?.sources).toEqual([source])
    })
  })

  describe('a quoted passage longer than one page', () => {
    const head = ['1 passage in 1 document.', 'document 4fa70c30-4935-5918-a250-cc9005c212cc "OIB-Richtlinie 2, Ausgabe Mai 2023"', '[1] 5.1.1, p.13']
    const quoted = Array.from({ length: 1_500 }, (_, at) => `> Zeile ${String(at).padStart(4, '0')}: Fluchtweg | Gehweglänge 40 m | Treppenhaus gemäß Tabelle 2a`)
    const lines = new Set([...head, ...quoted])
    const call = { name: 'knowledge-search', input: { query: 'Fluchtweg', shelf: 'base' } }
    const bodyOf = (page: string): string[] => page.split('\n').filter((line) => !/^(?:Page \d+ of \d+ of this answer\.|More: .*)$/.test(line) && line !== '')

    it('breaks between quoted lines, and the next page from answerPage starts on a whole line', async () => {
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { tool: 'knowledge_search', result: [...head, ...quoted].join('\n'), sources: [] } })

      const pages = [text(await callOperationTool(ctx(person), call))]
      for (let next = /^More: (?:read|change|delete)-operation (\{.*\})$/m.exec(pages[0] as string); next; next = /^More: (?:read|change|delete)-operation (\{.*\})$/m.exec(pages.at(-1) as string)) {
        expect(JSON.parse(next[1] as string)).toEqual({ ...call, input: { ...call.input, answerPage: pages.length + 1 } })
        pages.push(text(await callOperationTool(ctx(person), JSON.parse(next[1] as string))))
      }

      expect(pages.length).toBeGreaterThan(1)
      expect(pages.map((page) => /^Page (\d+) of (\d+) of this answer\.$/m.exec(page)?.slice(1))).toEqual(pages.map((_, at) => [String(at + 1), String(pages.length)]))
      expect(pages.slice(1).map((page) => page.split('\n')[0])).toEqual(pages.slice(0, -1).map((_, at) => quoted[pages.slice(0, at + 1).flatMap(bodyOf).length - head.length]))
      expect(pages.flatMap(bodyOf)).toEqual([...head, ...quoted])
      expect(pages.flatMap(bodyOf).every((line) => lines.has(line))).toBe(true)
    })
  })

  describe('the person’s own shelf, which their own client reads as it reads a project', () => {
    const signedTurn = { envelope: { header: 'env', signature: 'sig' }, decision: { header: 'dec', signature: 'dsig' } }
    const asked = async (origin: Parameters<typeof callOperationTool>[0], input: Record<string, unknown>) => {
      vi.mocked(callBackendOperation).mockResolvedValueOnce({ status: 200, ok: true, body: { result: 'hits' } })
      await callOperationTool(origin, { name: 'knowledge-search', input: { query: 'Attika', ...input } })
      return vi.mocked(callBackendOperation).mock.calls.at(-1)![3].ownShelf
    }

    it('is searched without a project, and where the call names it', async () => {
      expect(await asked(ctx(person), {})).toBe(true)
      expect(await asked(ctx(person), { shelf: 'personal' })).toBe(true)
    })

    it('stays out of a search in a project, which others’ answers draw on', async () => {
      expect(await asked(ctx(person), { shelf: PROJECT })).toBeUndefined()
      expect(await asked(ctx(person), { projectId: PROJECT })).toBeUndefined()
    })

    it.each(['a2a', 'platform'] as const)('is not signed for the %s door', async (door) => {
      expect(await asked({ ...ctx(person), door }, {})).toBeUndefined()
    })

    it('is left to the chat’s own decision in a turn', async () => {
      expect(await asked(ctx({ ...inProduct, signedTurn }), {})).toBeUndefined()
    })
  })

  describe('document-look, whose looks the door counts for every client alike (one-client step 4)', () => {
    const looked = (looks: number) => ({
      status: 200,
      ok: true,
      body: { result: [{ type: 'text', text: 'page' }], looks: [], look_budget: { looks, pages: 1, sheets: 0, regions: 0 } },
    })

    it('carries the looks this caller has spent to the next look, and keeps what the backend answers', async () => {
      const caller: AgentPrincipal = { ...person, clientId: 'looks-client' }
      vi.mocked(callBackendOperation).mockResolvedValueOnce(looked(1)).mockResolvedValueOnce(looked(2))
      const input = { name: 'document-look', input: { projectId: PROJECT, document: 'EG.pdf' } }

      await callOperationTool(ctx(caller), input)
      await callOperationTool(ctx(caller), input)

      const sent = vi.mocked(callBackendOperation).mock.calls.map((call) => call[3].looks)
      expect(sent).toEqual([
        { looks: 0, pages: 0, sheets: 0, regions: 0, period: 'five_minutes' },
        { looks: 1, pages: 1, sheets: 0, regions: 0, period: 'five_minutes' },
      ])
    })

    it('counts a turn’s looks apart from a person’s own client', async () => {
      vi.mocked(callBackendOperation).mockResolvedValue(looked(3))
      const signedTurn = { envelope: { header: 'env', signature: 'sig' }, decision: { header: 'dec', signature: 'dsig' } }
      const turnOne: AgentPrincipal = { ...inProduct, projectId: PROJECT, signedTurn, answerMessageId: 'm_look_1' }

      await callOperationTool(ctx(turnOne), { name: 'document-look', input: { document: 'EG.pdf' } })
      await callOperationTool(ctx({ ...turnOne, answerMessageId: 'm_look_2' }), { name: 'document-look', input: { document: 'EG.pdf' } })

      const sent = vi.mocked(callBackendOperation).mock.calls.map((call) => [call[3].looks?.looks, call[3].looks?.period])
      expect(sent).toEqual([
        [0, 'turn'],
        [0, 'turn'],
      ])
    })

    it('hands every client each look, and the page it can cite, as records beside the image', async () => {
      const look = { document: { id: 'doc_1', name: 'EG.pdf', shelf: 'stored' }, item: { origin: 'look', page: 1 }, read: '', shown: true }
      const source = { key: 'EG.pdf, p.1', title: 'EG.pdf', shelf: 'project' }
      vi.mocked(callBackendOperation).mockResolvedValue({
        status: 200,
        ok: true,
        body: { result: [{ type: 'text', text: 'page' }], sources: [source], looks: [look], look_budget: { looks: 1, pages: 1, sheets: 0, regions: 0 } },
      })

      const answer = await callOperationTool(ctx(person), { name: 'document-look', input: { projectId: PROJECT, document: 'EG.pdf' } })

      expect(recordsIn(answer)).toEqual({ sources: [source], looks: [look] })
    })

    it('sends no look budget with a read that shows no page', async () => {
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: 'x' } })

      await callOperationTool(ctx(person), { name: 'files-browse', input: { projectId: PROJECT, how: 'list', path: '/project/' } })

      expect(vi.mocked(callBackendOperation).mock.calls[0]?.[3].looks).toBeUndefined()
    })

    it('records the look budget the backend answers on the door span, for every client', async () => {
      const budget = { looks: 2, pages: 1, sheets: 0, regions: 0, period: 'five_minutes', looks_left: 10, pages_left: 3, sheets_left: 3 }
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: 'page', looks: [], look_budget: budget } })

      await callOperationTool(ctx(person), { name: 'document-look', input: { projectId: PROJECT, document: 'EG.pdf' } })

      expect(recordOperationCalled).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          operation: 'document-look',
          status: 200,
          looks: expect.objectContaining({ look_period: 'five_minutes', looks_used: 2, looks_left: 10, whole_pages_left: 3, contact_sheets_left: 3 }),
        }),
      )
    })

    it('records the backend’s problem code when it refuses a look', async () => {
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 403, ok: false, body: { error: 'You cannot use this project', code: 'forbidden' } })

      await callOperationTool(ctx(person), { name: 'document-look', input: { projectId: PROJECT, document: 'EG.pdf' } })

      expect(recordOperationCalled).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 403, problemCode: 'forbidden' }))
      expect(vi.mocked(recordOperationCalled).mock.calls.at(-1)?.[1]).not.toHaveProperty('looks')
    })
  })

  it('records an unknown operation’s refusal with its problem code', async () => {
    await callOperationTool(ctx(person), { name: 'no-such-operation', input: {} })

    expect(recordOperationCalled).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ decision: 'refused', status: 404, problemCode: 'UNKNOWN_OPERATION' }),
    )
  })

  describe('the measuring reads, which every client reads through the door (one-client step 4)', () => {
    const MEASURED = { headline: 'Lichte Raumhöhe', statement: 'gemessen: 2.47 m (±5 mm)', provenance: 'computed', value: '2.47 m', method: 'clearHeight' }
    const RECORDS = {
      reads: [{ name: 'haus.ifc', detail: 'measure · clearHeight' }],
      measurements: [MEASURED],
      read: { status: 'ok', counts: { hits: 1 } },
      collections: ['proj_1'],
    }

    it('answer one text and the records of what they read and measured, alike for a person’s token and a turn', async () => {
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { tool: 'ifc_measure', result: 'gemessen: 2.47 m', sources: [], ...RECORDS } })
      const signedTurn = { envelope: { header: 'env', signature: 'sig' }, decision: { header: 'dec', signature: 'dsig' } }
      const input = { name: 'ifc-measure', input: { operation: 'measure', measure: 'clearHeight' } }

      const asPerson = await callOperationTool(ctx(person), input)
      const asTurn = await callOperationTool(ctx({ ...inProduct, projectId: PROJECT, signedTurn }), input)

      expect(text(asPerson)).toBe('gemessen: 2.47 m')
      const { collections, ...shared } = RECORDS
      expect(asTurn.content).toEqual(asPerson.content)
      expect(recordsIn(asPerson)).toEqual(shared)
      expect(recordsIn(asTurn)).toEqual({ ...shared, collections })
    })

    it('keep an image block and carry the records beside it', async () => {
      const result = [
        { type: 'text', text: 'Plan EG' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBOR' } },
      ]
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result, reads: RECORDS.reads } })

      const answer = await callOperationTool(ctx(person), { name: 'ifc-measure', input: { operation: 'view', storey: 'EG' } })

      expect(answer.content).toEqual([
        { type: 'text', text: 'Plan EG' },
        { type: 'image', mimeType: 'image/png', data: 'iVBOR' },
      ])
      expect(recordsIn(answer)).toEqual({ reads: RECORDS.reads })
    })

    it('attach the file they made for a client that has no working directory, and hand it to a turn as a record', async () => {
      const file = { name: 'fehlt-1a2b3c4d.ids', mediaType: 'application/xml', text: '<ids/>' }
      const data = { tool: 'ifc_measure', operation: 'shopping_list', file }
      vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: 'IDS file written: fehlt-1a2b3c4d.ids', data } })
      const signedTurn = { envelope: { header: 'env', signature: 'sig' }, decision: { header: 'dec', signature: 'dsig' } }
      const input = { name: 'ifc-measure', input: { operation: 'shopping_list' } }

      const asPerson = await callOperationTool(ctx(person), input)
      const asTurn = await callOperationTool(ctx({ ...inProduct, projectId: PROJECT, signedTurn }), input)

      expect(asPerson.content).toEqual([
        { type: 'text', text: 'IDS file written: fehlt-1a2b3c4d.ids' },
        { type: 'resource', resource: { uri: 'workspace://operation/ifc-measure/fehlt-1a2b3c4d.ids', mimeType: 'application/xml', text: '<ids/>' } },
      ])
      expect(asTurn.content).toEqual([{ type: 'text', text: 'IDS file written: fehlt-1a2b3c4d.ids' }])
      expect(recordsIn(asTurn)).toEqual({ data })
    })
  })

  it('are described to the in-product agent like to every agent, the files of the office included', () => {
    for (const name of ['files-browse', 'passage-read']) {
      expect(describeOperation(ctx(inProduct), { name }).isError, name).toBeFalsy()
    }
    const found = structured(searchOperations(ctx(inProduct), { query: 'grep wording across documents' })).operations.map((op) => op.name)
    expect(found).toContain('files-browse')
  })
})

describe('an operation with variants', () => {
  const [add, remove] = LABEL_ROUTES as [AgentOperation, AgentOperation, AgentOperation]

  it('is listed once under its own name, not by the operations it runs', () => {
    const listed = structured(searchOperations(ctx(person), { query: '', domain: 'documents' })).operations.map((op) => op.name)
    expect(listed).toContain('label-change')
    expect(listed).not.toContain('label-add')
  })

  it('describes its values one line each, and the input of the one asked for', () => {
    const all = structured(describeOperation(ctx(person), { name: 'label-change' }))
    expect(all.discriminator).toBe('act')
    expect(all.variants).toEqual({ add: 'Add a label [change-operation]', remove: 'Remove a label (destructive) [delete-operation]' })
    expect(all.destructiveWhen).toBe('act: remove')
    const one = structured(describeOperation(ctx(person), { name: 'label-change', variant: 'remove' }))
    expect(one).toMatchObject({ variant: 'remove', annotations: { destructiveHint: true } })
    expect(one.inputSchema).toMatchObject({ properties: { act: { const: 'remove' }, id: {} } })
    expect(describeOperation(ctx(person), { name: 'label-change', variant: 'lock' }).isError).toBe(true)
  })

  it('runs the one route its value names, with the rest of the input', async () => {
    const input = { act: 'add', params: { id: 'doc_1' }, body: { label: 'Statik' } }
    const result = await callOperationTool(ctx(person), { name: 'label-change', input })
    expect(result.isError).toBeFalsy()
    expect(vi.mocked(callOperation).mock.calls.at(-1)?.[0]).toBe(add)
    expect(vi.mocked(callOperation).mock.calls.at(-1)?.[1]).toEqual({ params: { id: 'doc_1' }, body: { label: 'Statik' } })
    await callOperationTool(ctx(person), { name: 'label-change', input: { act: 'remove', params: { id: 'doc_1' } } })
    expect(vi.mocked(callOperation).mock.calls.at(-1)?.[0]).toBe(remove)
  })

  it('refuses a call without a value, naming the values', async () => {
    vi.mocked(callOperation).mockClear()
    const result = await callOperationTool(ctx(person), { name: 'label-change', input: { params: { id: 'doc_1' } } })
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('act: one of add, remove.')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('refuses a withheld value as it refuses a value that does not exist, and runs nothing', async () => {
    vi.mocked(callOperation).mockClear()
    const withheld = await callOperationTool(ctx(person), { name: 'label-change', input: { act: 'lock', params: { id: 'doc_1' } } })
    const unknown = await callOperationTool(ctx(person), { name: 'label-change', input: { act: 'lack', params: { id: 'doc_1' } } })
    expect(structured(withheld).problem).toMatchObject({ code: 'UNKNOWN_OPERATION', status: 404 })
    expect(text(withheld).replace('"lock"', '"lack"')).toBe(text(unknown))
    expect(text(withheld)).toContain('act: one of add, remove.')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('names no withheld value in the outline or a wrong variant', () => {
    const outline = structured(describeOperation(ctx(person), { name: 'label-change' }))
    expect(JSON.stringify(outline.inputSchema)).not.toContain('lock')
    expect((outline.inputSchema as { properties: { act: { enum: string[] } } }).properties.act.enum).toEqual(['add', 'remove'])
    expect(text(describeOperation(ctx(person), { name: 'label-change', variant: 'lock' }))).toContain('one of add, remove, not "lock"')
    expect(JSON.stringify(outlineSchemaOf(LABEL_CHANGE, ['add', 'remove', 'lock']))).toContain('lock')
    expect(JSON.stringify(outlineSchemaOf(LABEL_CHANGE, ['add', 'remove']))).not.toContain('lock')
  })

  it('records the call under the operation and its variant', async () => {
    vi.mocked(recordOperationCalled).mockClear()
    await callOperationTool(ctx(person), { name: 'label-change', input: { act: 'add', params: { id: 'doc_1' }, body: { label: 'A' } } })
    expect(vi.mocked(recordOperationCalled).mock.calls.at(-1)?.[1]).toMatchObject({ operation: 'label-add', decision: 'run' })
  })
})
