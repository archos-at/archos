// @disk-inputs: tests/fixtures/backend-tools.schema.json
/**
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { WORKSPACE_PROVIDER } from '@/lib/brand'
import { NotFoundError } from '@/lib/api/errors'
import { verifyRequestContextEnvelope } from '@/lib/request-context'
import { AGENT_OPERATIONS } from './catalog'
import {
  backendRefusal,
  BACKEND_OPERATIONS,
  callBackendOperation,
  toMcpContent,
} from './backend-operations'
import { MAX_TEXT_BYTES } from './dispatch'
import { DEFAULT_EXCERPTS } from './door-text'

const requireProjectAccess = vi.hoisted(() => vi.fn())
const resolveTurnContext = vi.hoisted(() => vi.fn())
const knowledgeContextForTurn = vi.hoisted(() => vi.fn())
const knowledgeContextForJurisdiction = vi.hoisted(() => vi.fn())
const resolveJurisdiction = vi.hoisted(() => vi.fn())
const RELEASED = [{ territoryId: 'AT-6', name: 'Steiermark', aliases: [] }]
const releasedJurisdictions = vi.hoisted(() => vi.fn())
const KNOWLEDGE_CONTEXT = { gate: { state: 'coverage' }, sources: [{ key: 'at-ris', revisionId: 'rev_1' }] }
const STYRIA_CONTEXT = { gate: { state: 'core', leaves: [{ territoryId: 'AT-6', basis: 'jurisdiction', places: ['Steiermark'] }] } }

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess }))
vi.mock('@/lib/base-knowledge/context/service', () => ({ knowledgeContextForTurn, knowledgeContextForJurisdiction }))
vi.mock('@/lib/base-knowledge/context/jurisdiction', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/base-knowledge/context/jurisdiction')>()),
  resolveJurisdiction,
}))
vi.mock('@/lib/base-knowledge/context/released-jurisdictions', () => ({ releasedJurisdictions }))
vi.mock('@/lib/turns/turn-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/turns/turn-context')>()),
  resolveTurnContext,
}))

const SECRET = 'a-shared-secret' // pragma: allowlist secret
const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: 'Ada',
  accessToken: 'token-never-forwarded',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: null,
} satisfies AuthorizedSession

const fetchMock = vi.fn()

function backendAnswers(status: number, body: unknown): void {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  )
}

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.stubEnv('BACKEND_URL', 'http://aiq-api:8000')
  vi.stubGlobal('fetch', fetchMock)
  requireProjectAccess.mockResolvedValue({
    role: 'project-viewer',
    closed: false,
    readsBecauseClosed: false,
  })
  resolveTurnContext.mockResolvedValue({
    scope: ['proj_x'],
    scopedCollections: [{ collection: 'proj_x', shelf: 'project' }],
    header: 'ignored',
    organizationId: 'org_1',
    userId: 'user_1',
    accessToken: 'token-never-forwarded',
    projectId: PROJECT,
    memoryReflectionEnabled: false,
  })
  knowledgeContextForTurn.mockResolvedValue(KNOWLEDGE_CONTEXT)
  knowledgeContextForJurisdiction.mockResolvedValue(STYRIA_CONTEXT)
  releasedJurisdictions.mockResolvedValue(RELEASED)
  resolveJurisdiction.mockReturnValue({ ok: true, jurisdiction: { territoryId: 'AT-6', name: 'Steiermark' } })
  backendAnswers(200, { tool: 'knowledge_search', result: 'passage' })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('the operations', () => {
  it('are the eight read tools, named like the catalog and unique across it', () => {
    expect(BACKEND_OPERATIONS.map((op) => op.name)).toEqual([
      'knowledge-search',
      'passage-read',
      'files-browse',
      'document-look',
      'ifc-measure',
      'drawing-measure',
      'dxf-measure',
      'law-lookup',
    ])
    const catalogNames = new Set(AGENT_OPERATIONS.map((op) => op.name))
    for (const op of BACKEND_OPERATIONS) {
      expect(op.name).toMatch(/^[a-z]+(-[a-z]+)+$/)
      expect(op.name.length).toBeLessThanOrEqual(52)
      expect(catalogNames.has(op.name), `${op.name} is also a catalog operation`).toBe(false)
      expect(['knowledge', 'bim', 'documents']).toContain(op.domain)
    }
  })

  it('offer every tool the contract lists, and no other', () => {
    const fixture = JSON.parse(
      readFileSync(
        join(
          dirname(fileURLToPath(import.meta.url)),
          '../../tests/fixtures/backend-tools.schema.json'
        ),
        'utf8'
      )
    ) as { tools: { name: string; description: string; inputSchema: { properties?: Record<string, unknown> } }[] }

    expect(BACKEND_OPERATIONS.map((op) => op.tool)).toEqual(fixture.tools.map((tool) => tool.name))
    for (const tool of fixture.tools) {
      const op = BACKEND_OPERATIONS.find((candidate) => candidate.tool === tool.name)
      expect(op?.description.length).toBeGreaterThan(200)
      expect(op?.description).not.toBe(tool.description)
      const doorOnly = op?.doorArguments ?? []
      const own = Object.keys(op?.inputSchema.properties ?? {}).filter((key) => key !== 'projectId' && !doorOnly.includes(key))
      expect(own).toEqual(Object.keys(tool.inputSchema.properties ?? {}).filter((key) => key !== 'conclusion'))
      expect(op?.inputSchema.required ?? []).not.toContain('conclusion')
    }
  })

  it('offer a contact sheet to every client: it tiles the drafts of the call’s conversation, and a call in none has none', () => {
    const look = BACKEND_OPERATIONS.find((op) => op.name === 'document-look')

    expect(look?.inputSchema.properties).toHaveProperty('region')
    expect(look?.inputSchema.properties).toHaveProperty('contact_sheet')
    expect(look?.countsLooks).toBe(true)
  })

  it('are all reads, and only the building model, which a project holds, asks for a project', () => {
    const measures = BACKEND_OPERATIONS.filter((op) => op.reads === 'project').map((op) => op.name)
    expect(measures).toEqual(['ifc-measure'])
    for (const op of BACKEND_OPERATIONS) {
      expect(op.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: op.name === 'law-lookup',
      })
      const schema = op.inputSchema
      expect(Object.keys(schema.properties ?? {}).includes('projectId')).toBe(op.name !== 'law-lookup')
      expect((schema.required ?? []).includes('projectId')).toBe(measures.includes(op.name))
    }
  })
})

describe('the reads a base-corpus hit leads to take the shelf word', () => {
  it.each(['knowledge-search', 'passage-read'])('%s reads the shared corpus with shelf base and no project', async (name) => {
    backendAnswers(200, { tool: 'x', result: 'x' })
    const base = await callBackendOperation(name, { query: 'OIB 2', document: 'OIB 2', shelf: 'base' }, session, { kind: 'external' })
    expect(base.status).not.toBe(400)
  })

  it.each(['knowledge-search', 'passage-read'])('%s names the shelves when it is asked for a project’s shelf without the project', async (name) => {
    backendAnswers(200, { tool: 'x', result: 'x' })
    const none = await callBackendOperation(name, { query: 'OIB 2', document: 'OIB 2', shelf: 'project' }, session, { kind: 'external' })
    expect(none).toMatchObject({ status: 400, ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
    const said = (none.body as { error: string }).error
    expect(said).toContain('"office_shelf" for the office shelf')
    expect(said).toContain('project-list')
  })

  it.each(['knowledge-search', 'passage-read'])('%s describes shelf with the same choices', (name) => {
    const shelf = (BACKEND_OPERATIONS.find((op) => op.name === name)?.inputSchema.properties as Record<string, { description: string }>).shelf
    expect(shelf.description).toContain('office_shelf')
    expect(shelf.description).toContain('personal')
    expect(shelf.description).toContain('project-list')
    expect(shelf.description).toContain('base')
  })
})

describe('a backend operation named without what it requires', () => {
  it('is refused by the door in plain words, before the backend is called', async () => {
    backendAnswers(200, { tool: 'knowledge_search', result: 'x' })
    const refused = await callBackendOperation('knowledge-search', { projectId: PROJECT }, session, { projectId: PROJECT, kind: 'external' })
    expect(refused).toMatchObject({ status: 400, ok: false })
    expect((refused.body as { error: string }).error).toBe(
      'knowledge-search needs query. describe-operation with { name: "knowledge-search" } shows its input.'
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not ask passage-read for a document when it was given a citation', () => {
    const schema = BACKEND_OPERATIONS.find((op) => op.name === 'passage-read')?.inputSchema
    expect(schema?.required ?? []).not.toContain('document')
    expect(Object.keys(schema?.properties ?? {})).toContain('citation')
  })
})

describe('callBackendOperation', () => {
  it('searches without a project when shelf is base or omitted, and names the shelves when it is a project shelf without one', async () => {
    backendAnswers(200, { tool: 'knowledge_search', result: 'x' })
    const base = await callBackendOperation('knowledge-search', { query: 'OIB 2', shelf: 'base' }, session, { kind: 'external' })
    expect(base.status).not.toBe(400)
    backendAnswers(200, { tool: 'knowledge_search', result: 'x' })
    const every = await callBackendOperation('knowledge-search', { query: 'OIB 2' }, session, { kind: 'external' })
    expect(every).toMatchObject({ status: 200, ok: true })
    const other = await callBackendOperation('knowledge-search', { query: 'OIB 2', shelf: 'project' }, session, { kind: 'external' })
    expect(other).toMatchObject({ status: 400, ok: false })
  })

  it('signs the person’s turn context for the project and posts it with the internal token', async () => {
    const result = await callBackendOperation(
      'knowledge-search',
      { projectId: PROJECT, query: 'Fluchtweg' },
      session,
      {
        projectId: PROJECT,
        kind: 'external',
      }
    )

    expect(result).toEqual({
      status: 200,
      ok: true,
      body: { tool: 'knowledge_search', result: 'passage' },
    })
    expect(resolveTurnContext).toHaveBeenCalledWith(session, { projectId: PROJECT, kind: 'external' })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://aiq-api:8000/v1/internal/tools/knowledge_search')
    const headers = init.headers as Record<string, string>
    expect(headers['x-internal-token']).toBe(SECRET)
    const verified = verifyRequestContextEnvelope(
      headers['x-request-context'],
      headers['x-request-context-sig'],
      SECRET
    )
    expect(verified).toMatchObject({
      organizationId: 'org_1',
      userId: 'user_1',
      projectId: PROJECT,
      collectionScope: ['proj_x'],
    })
    expect(Object.keys(headers).sort()).toEqual([
      'content-type',
      'x-internal-token',
      'x-request-context',
      'x-request-context-sig',
    ])
  })

  it('sends the tool its arguments without the project, which the envelope carries', async () => {
    await callBackendOperation('passage-read', { projectId: PROJECT, document: 'OIB 2' }, session, {
      kind: 'external',
      projectId: PROJECT,
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toEqual({ arguments: { document: 'OIB 2' }, door_operation: 'passage-read', knowledge_context: KNOWLEDGE_CONTEXT })
  })

  it('keeps the door’s idempotencyKey from the tool, which takes no such argument and would refuse the call', async () => {
    await callBackendOperation('law-lookup', { instrument: 'BO Wien', provisions: ['§ 1'], idempotencyKey: 'turn-1:call-1' }, session, {
      kind: 'external',
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(init.body as string).arguments).toEqual({ instrument: 'BO Wien', provisions: ['§ 1'] })
  })

  it('hands a search and a read the editions of the guidelines and the Länder each binds in, which a door call has no turn to carry', async () => {
    const editions = [{ editionId: 'edition:code-4-2023', designation: 'Code 4', title: 'Escape', label: 'Edition May 2023', bindings: [], corpusFiles: ['code-4-2023.pdf'] }]
    knowledgeContextForTurn.mockResolvedValue({ editions })

    await callBackendOperation('knowledge-search', { query: 'Fluchtweg', shelf: 'base' }, session, { kind: 'external' })
    await callBackendOperation('passage-read', { projectId: PROJECT, document: 'OIB 2' }, session, { kind: 'external', projectId: PROJECT })

    const [search, read] = fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string))
    expect(knowledgeContextForTurn).toHaveBeenCalledWith('org_1', null, undefined, null, 'operation')
    expect(search.knowledge_editions).toEqual(editions)
    expect(read.knowledge_editions).toEqual(editions)
  })

  it('forwards the door call’s traceparent, so the tool’s span sits in the door call’s Langfuse trace', async () => {
    const traceparent = `00-${'a'.repeat(32)}-${'b'.repeat(16)}-01`
    await callBackendOperation('passage-read', { projectId: PROJECT, document: 'OIB 2' }, session, {
      kind: 'external',
      projectId: PROJECT,
      traceparent,
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect((init.headers as Record<string, string>).traceparent).toBe(traceparent)
  })

  it('states a PDF for the drawing tool, whose entitlement the door checked before the call', async () => {
    await callBackendOperation('drawing-measure', { projectId: PROJECT, document: 'EG.pdf', operation: 'sheet' }, session, {
      kind: 'external',
      projectId: PROJECT,
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toEqual({
      arguments: { document: 'EG.pdf', operation: 'sheet' },
      door_operation: 'drawing-measure',
      stated_kinds: ['pdf'],
    })
  })

  it('puts the operations’ names in the tool’s hints', async () => {
    backendAnswers(200, {
      tool: 'knowledge_search',
      result: 'Found 3 passages in 3 documents, best first:\n\nOpen with `read_passage(document=…, page=…)`.',
    })

    const ranked = await callBackendOperation('knowledge-search', { query: 'x' }, session, {
      kind: 'external',
      projectId: PROJECT,
    })
    const text = (ranked.body as { result: string }).result
    expect(text).toContain('`passage-read` with input {document=…, page=…}')
    expect(text).not.toContain('read_passage')
  })

  it.each([
    [{ query: 'x', excerpts: 2 }, 2],
    [{ query: 'x' }, DEFAULT_EXCERPTS],
    [{ query: 'x', limit: 3 }, DEFAULT_EXCERPTS],
    [{ query: 'x', match: 'exact' }, undefined],
  ])('asks the printer for the texts of %j beside the tool’s own arguments', async (input, excerpts) => {
    const printed = '8 passages in 8 documents, best first.\n\ndocument "Doc"\n[1] 5.1, p.1\n> `read_passage` stays as written'
    backendAnswers(200, { tool: 'knowledge_search', result: printed })

    const answer = await callBackendOperation('knowledge-search', input, session, { kind: 'external', projectId: PROJECT })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const { excerpts: _door, ...own } = input as { query: string; excerpts?: number }
    expect(JSON.parse(init.body as string)).toEqual({
      arguments: own,
      door_operation: 'knowledge-search',
      knowledge_context: KNOWLEDGE_CONTEXT,
      ...(excerpts === undefined ? {} : { excerpts }),
    })
    expect((answer.body as { result: string }).result).toBe(printed)
  })

  describe('for the in-product agent, the turn’s own signed envelope (ADR-0221)', () => {
    const signed = { envelope: { header: 'turn-env', signature: 'turn-sig' }, decision: { header: 'turn-dec', signature: 'turn-dsig' } }
    const sentHeaders = () => (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers as Record<string, string>

    it('goes on unchanged, with the turn decision, for a read of the turn’s own project, after the project check', async () => {
      await callBackendOperation('knowledge-search', { projectId: PROJECT, query: 'x' }, session, {
        projectId: PROJECT,
        kind: 'chat',
        turn: { signed, projectId: PROJECT },
      })

      expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, expect.arrayContaining(['project:chat']))
      expect(resolveTurnContext).not.toHaveBeenCalled()
      expect(sentHeaders()).toMatchObject({
        'x-request-context': 'turn-env',
        'x-request-context-sig': 'turn-sig',
        'x-turn-decision': 'turn-dec',
        'x-turn-decision-signature': 'turn-dsig',
      })
    })

    it('never signs afresh: a read of another project inside the turn is refused before anything is sent', async () => {
      const result = await callBackendOperation('knowledge-search', { projectId: PROJECT, query: 'x' }, session, {
        projectId: PROJECT,
        kind: 'chat',
        turn: { signed, projectId: 'proj_turn' },
      })

      expect(result).toMatchObject({ status: 403, ok: false })
      expect(JSON.stringify(result.body)).toContain('proj_turn')
      expect(resolveTurnContext).not.toHaveBeenCalled()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('refuses a named project inside a turn that belongs to none', async () => {
      const result = await callBackendOperation('knowledge-search', { projectId: PROJECT, query: 'x' }, session, {
        projectId: PROJECT,
        kind: 'chat',
        turn: { signed, projectId: null },
      })

      expect(result.status).toBe(403)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each(BACKEND_OPERATIONS.filter((op) => op.reads !== 'law').map((op) => [op.name, op] as const))(
      'never asks a conversation without a project for one: %s',
      async (name, op) => {
        backendAnswers(200, { tool: op.tool, result: 'x' })
        const args = Object.fromEntries((op.inputSchema.required ?? []).filter((key) => key !== 'projectId').map((key) => [key, 'x']))
        const result = await callBackendOperation(name, args, session, { kind: 'chat', turn: { signed, projectId: null } })

        expect(result.status).toBe(200)
        expect(requireProjectAccess).not.toHaveBeenCalled()
        expect(sentHeaders()['x-request-context']).toBe('turn-env')
      }
    )

    it('reads the turn’s own project when the call names none, on the turn’s envelope', async () => {
      await callBackendOperation('passage-read', { document: 'OIB 2' }, session, {
        kind: 'chat',
        turn: { signed, projectId: PROJECT },
      })

      expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, expect.arrayContaining(['project:chat']))
      expect(resolveTurnContext).not.toHaveBeenCalled()
      expect(sentHeaders()['x-request-context']).toBe('turn-env')
    })

    it('gets the one text every client reads, with operation names (one-client step 4)', async () => {
      const raw = 'Found 3 passages in 3 documents, best first:\n\nOpen with `read_passage(document=…, page=…)`.'
      backendAnswers(200, { tool: 'knowledge_search', result: raw })
      const asTurn = await callBackendOperation('knowledge-search', { query: 'x', match: 'exact' }, session, {
        projectId: PROJECT,
        kind: 'chat',
        turn: { signed, projectId: PROJECT },
      })
      backendAnswers(200, { tool: 'knowledge_search', result: raw })
      const asPerson = await callBackendOperation('knowledge-search', { query: 'x', match: 'exact' }, session, {
        projectId: PROJECT,
        kind: 'external',
      })

      expect((asTurn.body as { result: string }).result).toContain('passage-read')
      expect(asTurn.body).toEqual(asPerson.body)
    })

    it('carries the law sources of the turn’s own project to a law lookup, which names none', async () => {
      backendAnswers(200, { tool: 'law_lookup', result: 'Par. 1', sources: [] })
      await callBackendOperation('law-lookup', { instrument: 'BO Wien', provisions: ['§ 1'] }, session, {
        kind: 'chat',
        turn: { signed, projectId: PROJECT },
      })

      expect(resolveTurnContext).not.toHaveBeenCalled()
      expect(sentHeaders()).toMatchObject({ 'x-request-context': 'turn-env', 'x-turn-decision': 'turn-dec' })
      expect(knowledgeContextForTurn).toHaveBeenCalledWith('org_1', PROJECT, undefined, null, 'operation')
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
      expect(JSON.parse(init.body as string)).toEqual({
        arguments: { instrument: 'BO Wien', provisions: ['§ 1'] },
        door_operation: 'law-lookup',
        knowledge_context: KNOWLEDGE_CONTEXT,
      })
    })
  })

  it('refuses a project the person may not chat in, before anything is signed or sent', async () => {
    requireProjectAccess.mockRejectedValue(new NotFoundError())

    const result = await callBackendOperation('knowledge-search', { query: 'x' }, session, {
      kind: 'external',
      projectId: PROJECT,
    })

    expect(result.status).toBe(403)
    expect(result.ok).toBe(false)
    expect(requireProjectAccess).toHaveBeenCalledWith(
      session,
      PROJECT,
      expect.arrayContaining(['project:chat'])
    )
    expect(resolveTurnContext).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks for a project when the tool needs one, and runs the law lookup without', async () => {
    const missing = await callBackendOperation('ifc-measure', {}, session, { kind: 'external' })
    expect(missing).toMatchObject({ status: 400, ok: false })
    expect(fetchMock).not.toHaveBeenCalled()

    backendAnswers(200, { tool: 'law_lookup', result: 'Par. 1' })
    const lookup = await callBackendOperation('law-lookup', { instrument: 'BO Wien', provisions: ['§ 1'] }, session, { kind: 'external' })
    expect(lookup.status).toBe(200)
    expect(requireProjectAccess).not.toHaveBeenCalled()
    expect(resolveTurnContext).toHaveBeenCalledWith(session, { projectId: undefined, kind: 'external' })
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe(
      'http://aiq-api:8000/v1/internal/tools/law_lookup'
    )
    expect(knowledgeContextForTurn).toHaveBeenCalledWith('org_1', null, undefined, null, 'operation')
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(init.body as string).knowledge_context).toEqual(KNOWLEDGE_CONTEXT)
  })

  it.each(BACKEND_OPERATIONS.filter((op) => op.reads === 'project').map((op) => [op.name, op] as const))(
    'asks a person’s own client which project %s measures in',
    async (name, op) => {
      const args = Object.fromEntries((op.inputSchema.required ?? []).filter((key) => key !== 'projectId').map((key) => [key, 'x']))
      const asked = await callBackendOperation(name, args, session, { kind: 'external' })
      expect(asked).toMatchObject({ status: 400, ok: false })
      expect((asked.body as { error: string }).error).toContain('pass projectId')
      expect(fetchMock).not.toHaveBeenCalled()
    }
  )

  it.each([{ run_file: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b', contact_sheet: true }, { document: 'oib-rl_2_ausgabe_mai_2023.pdf', page: 6 }])(
    'looks without a project at what belongs to none: %o',
    async (asked) => {
      backendAnswers(200, { tool: 'look', result: 'page' })
      const looked = await callBackendOperation('document-look', asked, session, { kind: 'external' })
      expect(looked.status).toBe(200)
      expect(requireProjectAccess).not.toHaveBeenCalled()
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
      expect(JSON.parse(init.body as string).arguments).toEqual(asked)
    }
  )

  it('signs the person’s own shelf for a call that reads it, and for no other', async () => {
    backendAnswers(200, { tool: 'knowledge_search', result: 'hits' })
    await callBackendOperation('knowledge-search', { query: 'Attika' }, session, { kind: 'external', ownShelf: true })
    expect(resolveTurnContext).toHaveBeenLastCalledWith(session, { projectId: undefined, kind: 'external', ownShelf: true })
    await callBackendOperation('knowledge-search', { query: 'Attika' }, session, { kind: 'external' })
    expect(resolveTurnContext).toHaveBeenLastCalledWith(session, { projectId: undefined, kind: 'external' })
  })

  it('reads the knowledge context only for an operation that needs it, a search among them so it can put the edition binding at the project first', async () => {
    await callBackendOperation('files-browse', { projectId: PROJECT }, session, { projectId: PROJECT, kind: 'external' })
    expect(knowledgeContextForTurn).not.toHaveBeenCalled()

    await callBackendOperation('knowledge-search', { projectId: PROJECT, query: 'x' }, session, { projectId: PROJECT, kind: 'external' })
    expect(knowledgeContextForTurn).toHaveBeenCalledTimes(1)
    const [, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
    expect(JSON.parse(init.body as string).knowledge_context).toEqual(KNOWLEDGE_CONTEXT)
  })

  it('hands a read the project’s law, so a guideline named without its edition opens the one binding there', async () => {
    await callBackendOperation('passage-read', { projectId: PROJECT, document: 'OIB-Richtlinie 2' }, session, { projectId: PROJECT, kind: 'external' })
    expect(knowledgeContextForTurn).toHaveBeenCalledWith('org_1', PROJECT, undefined, null, 'operation')
    const [, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
    expect(JSON.parse(init.body as string).knowledge_context).toEqual(KNOWLEDGE_CONTEXT)
  })

  it('answers an unknown name without calling anything', async () => {
    const result = await callBackendOperation('file_draft', {}, session, { projectId: PROJECT, kind: 'external' })

    expect(result).toMatchObject({ status: 404, ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('passes the backend’s refusal through with its status, in the routes’ error envelope', async () => {
    const issues = [{ loc: ['top_k'], msg: 'Input should be a valid integer' }]
    backendAnswers(422, { detail: { error: 'invalid_arguments', tool: 'knowledge_search', issues } })

    const result = await callBackendOperation('knowledge-search', { query: 'x', top_k: 'many' }, session, {
      kind: 'external',
      projectId: PROJECT,
    })

    expect(result).toEqual({
      status: 422,
      ok: false,
      body: {
        error: 'The backend refused the call (invalid_arguments)',
        code: 'invalid_arguments',
        details: issues,
      },
    })
  })

  it('normalises every refusal shape the backend has once, here', () => {
    expect(backendRefusal(403, { detail: { error: 'context_envelope_required', detail: 'a signed envelope' } }).body).toEqual({
      error: 'The backend refused the call (context_envelope_required: a signed envelope)',
      code: 'context_envelope_required',
    })
    expect(backendRefusal(500, { detail: 'Internal Server Error' }).body).toEqual({ error: 'Internal Server Error', code: 'http_500' })
    expect(backendRefusal(502, 'Bad Gateway').body).toEqual({ error: 'The backend answered HTTP 502', code: 'http_502' })
  })

  it('reads the backend’s answer no further than a route’s (MAX_TEXT_BYTES)', async () => {
    fetchMock.mockResolvedValue(
      new Response('x', { status: 200, headers: { 'content-type': 'application/json', 'content-length': String(MAX_TEXT_BYTES + 1) } })
    )
    const result = await callBackendOperation('knowledge-search', { query: 'x' }, session, { projectId: PROJECT, kind: 'external' })
    expect(result.body).toMatchObject({ oversized: true })
  })

  it('does not sign for a backend it cannot safely send the token to, or without the secret', async () => {
    vi.stubEnv('BACKEND_URL', 'http://backend.example.com')
    expect(
      (await callBackendOperation('knowledge-search', { query: 'x' }, session, { projectId: PROJECT, kind: 'external' })).status
    ).toBe(503)

    vi.stubEnv('BACKEND_URL', 'http://aiq-api:8000')
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    expect(
      (await callBackendOperation('knowledge-search', { query: 'x' }, session, { projectId: PROJECT, kind: 'external' })).status
    ).toBe(503)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports a backend that does not answer as 503, and one that is too slow as 504', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    expect(
      (await callBackendOperation('knowledge-search', { query: 'x' }, session, { projectId: PROJECT, kind: 'external' })).status
    ).toBe(503)

    fetchMock.mockRejectedValue(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))
    expect(
      (await callBackendOperation('knowledge-search', { query: 'x' }, session, { projectId: PROJECT, kind: 'external' })).status
    ).toBe(504)
  })
})

describe('toMcpContent', () => {
  it('keeps text as text and turns a page image into an image block', () => {
    expect(toMcpContent('Passage')).toEqual([{ type: 'text', text: 'Passage' }])
    expect(
      toMcpContent([
        { type: 'text', text: 'Seite 3' },
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } },
      ])
    ).toEqual([
      { type: 'text', text: 'Seite 3' },
      { type: 'image', mimeType: 'image/jpeg', data: 'QUJD' },
    ])
  })
})

describe('explicit jurisdiction on document and law operations', () => {
  it.each(['knowledge-search', 'passage-read', 'law-lookup'])(
    '%s resolves an explicit jurisdiction to that Land and sends it its own context',
    async (name) => {
      backendAnswers(200, { tool: 'x', result: 'x' })
      const args = { query: 'x', document: 'OIB 2', instrument: 'BO Wien', jurisdiction: 'Steiermark' }
      await callBackendOperation(name, args, session, { projectId: PROJECT, kind: 'external' })
      expect(releasedJurisdictions).toHaveBeenCalledWith('org_1')
      expect(resolveJurisdiction).toHaveBeenCalledWith(RELEASED, KNOWLEDGE_CONTEXT, 'Steiermark')
      expect(knowledgeContextForJurisdiction).toHaveBeenCalledWith('org_1', PROJECT, 'AT-6')
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
      const sent = JSON.parse(init.body as string)
      expect(sent.knowledge_context).toEqual(STYRIA_CONTEXT)
      expect(sent.arguments.jurisdiction).toBe('AT-6')
    }
  )

  it('refuses an unknown jurisdiction with the names it accepts and calls nothing', async () => {
    resolveJurisdiction.mockReturnValue({
      ok: false,
      reason: 'unknown',
      candidates: [{ territoryId: 'AT-6', name: 'Steiermark' }],
      message: "jurisdiction 'Atlantis' is not a released territory. Valid: Steiermark.",
    })
    const result = await callBackendOperation(
      'knowledge-search',
      { query: 'x', jurisdiction: 'Atlantis' },
      session,
      { kind: 'external' }
    )
    expect(result).toMatchObject({ status: 400, ok: false })
    expect((result.body as { code: string }).code).toBe('invalid_jurisdiction')
    expect((result.body as { error: string }).error).toContain('Steiermark')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('uses the turn context when jurisdiction is omitted', async () => {
    backendAnswers(200, { tool: 'x', result: 'x' })
    await callBackendOperation('passage-read', { projectId: PROJECT, document: 'OIB 2' }, session, {
      projectId: PROJECT,
      kind: 'external',
    })
    expect(resolveJurisdiction).not.toHaveBeenCalled()
    expect(releasedJurisdictions).not.toHaveBeenCalled()
    expect(knowledgeContextForJurisdiction).not.toHaveBeenCalled()
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(init.body as string).knowledge_context).toEqual(KNOWLEDGE_CONTEXT)
  })

  it('keeps a filed project context when the explicit jurisdiction lies on its site chain', async () => {
    const filed = {
      ...KNOWLEDGE_CONTEXT,
      gate: { state: 'core', leaves: [{ territoryId: 'AT-9', basis: 'project', places: ['Wien'] }] },
      chains: { 'AT-9': ['AT-9', 'AT'] },
    }
    knowledgeContextForTurn.mockResolvedValue(filed)
    resolveJurisdiction.mockReturnValue({ ok: true, jurisdiction: { territoryId: 'AT-9', name: 'Wien' } })
    backendAnswers(200, { tool: 'x', result: 'x' })
    await callBackendOperation('knowledge-search', { query: 'x', jurisdiction: 'Wien' }, session, { kind: 'external' })
    expect(knowledgeContextForJurisdiction).not.toHaveBeenCalled()
    const [, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
    expect(JSON.parse(init.body as string).knowledge_context).toEqual(filed)
  })
})

describe('a project without a site', () => {
  const UNPLACED = { ...KNOWLEDGE_CONTEXT, gate: { state: 'site_unknown', reason: 'no_site', leaves: [] } }
  const refusalOf = (result: { body: unknown }) => result.body as { code: string; error: string }

  beforeEach(() => {
    knowledgeContextForTurn.mockResolvedValue(UNPLACED)
    backendAnswers(200, { tool: 'x', result: 'x' })
  })

  it.each([
    ['law-lookup', { instrument: 'Bauordnung' }],
    ['knowledge-search', { query: 'Fluchtweg' }],
    ['knowledge-search', { query: 'Fluchtweg', shelf: 'base' }],
    ['passage-read', { document: 'OIB-Richtlinie 4' }],
    ['law-lookup', { instrument: 'Bauordnung', jurisdiction: ' ' }],
  ] as const)('refuses %s %j without jurisdiction, naming the missing site and the states to ask about, and reads no law', async (name, args) => {
    const result = await callBackendOperation(name, args, session, { projectId: PROJECT, kind: 'external' })

    expect(result).toMatchObject({ status: 400, ok: false })
    expect(refusalOf(result).code).toBe('site_unknown')
    expect(refusalOf(result).error).toContain('this project has no site')
    expect(refusalOf(result).error).toContain('The office has building law for Steiermark.')
    expect(refusalOf(result).error).toContain('`jurisdiction`')
    expect(releasedJurisdictions).toHaveBeenCalledWith('org_1')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists at most sixteen states, and says so when the office has none released', async () => {
    const states = Array.from({ length: 20 }, (_, index) => ({ territoryId: `XS-${index}`, name: `Land ${index}`, aliases: [] }))
    releasedJurisdictions.mockResolvedValueOnce(states)
    const many = refusalOf(await callBackendOperation('law-lookup', { instrument: 'Bauordnung' }, session, { projectId: PROJECT, kind: 'external' }))
    expect(many.error).toContain('Land 15, …. Pass')
    expect(many.error).not.toContain('Land 16')

    releasedJurisdictions.mockResolvedValueOnce([])
    const none = refusalOf(await callBackendOperation('law-lookup', { instrument: 'Bauordnung' }, session, { projectId: PROJECT, kind: 'external' }))
    expect(none.error).toContain('No country’s building law is released for this office')
    expect(none.error).toContain(`Only ${WORKSPACE_PROVIDER} releases`)
    expect(none.error).not.toContain('Pass `jurisdiction`')
  })

  it('says a conversation in no project has no project site', async () => {
    const result = await callBackendOperation('law-lookup', { instrument: 'Bauordnung' }, session, { kind: 'external' })

    expect(refusalOf(result).code).toBe('site_unknown')
    expect(refusalOf(result).error).toContain('this conversation belongs to no project')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['knowledge-search', 'passage-read', 'law-lookup'])('reads %s for an explicit jurisdiction', async (name) => {
    const args = { query: 'x', document: 'OIB 4', instrument: 'Baugesetz', jurisdiction: 'Steiermark' }
    const result = await callBackendOperation(name, args, session, { projectId: PROJECT, kind: 'external' })

    expect(result.ok).toBe(true)
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(init.body as string).arguments.jurisdiction).toBe('AT-6')
  })

  it.each(['knowledge-search', 'passage-read'])('lets %s read the project’s own documents without one', async (name) => {
    const args = { query: 'Baubeschreibung', document: 'Baubeschreibung', shelf: 'project' }
    const result = await callBackendOperation(name, args, session, { projectId: PROJECT, kind: 'external' })

    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reads the law of a site the project names, as before', async () => {
    knowledgeContextForTurn.mockResolvedValue({
      ...UNPLACED,
      gate: { state: 'core', leaves: [{ territoryId: 'AT-5', basis: 'project', places: ['Salzburg'] }] },
    })
    const result = await callBackendOperation('law-lookup', { instrument: 'Baupolizeigesetz' }, session, {
      projectId: PROJECT,
      kind: 'external',
    })

    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(['knowledge-search', 'passage-read', 'law-lookup'])('tells the agent %s is refused without a project site', (name) => {
    const op = BACKEND_OPERATIONS.find((candidate) => candidate.name === name)
    const jurisdiction = (op?.inputSchema.properties as Record<string, { description: string }>).jurisdiction

    expect(op?.description).toMatch(/[Ww]ithout (?:one|a project site)[^.;]* refused/)
    expect(jurisdiction.description).toContain('Omitted: the project’s site; without one the call is refused.')
  })
})
