/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { LEGAL_HOLD_CODE, purgeProject, sessionCollectionName } from './purge-project.js'
import { sessionCollectionName as appSessionCollectionName } from '../bff/retrieval-scope/collection-scope'

/**
 * A tagged-template stand-in for a postgres.js transaction.
 *
 * What it models: the SEQUENCE of statements, their text, and the values bound
 * to each one. What it deliberately does NOT model: parameter expansion. Real
 * postgres.js turns `sql(array)` into one placeholder per element and the server
 * refuses past 65535 of them; here every call resolves to `[]` regardless. So a
 * test written on this mock can prove that a statement binds one value rather
 * than N, and cannot prove what the server would do with either — see the
 * comment on the subquery test below.
 *
 * `expansions` records calls made as a FUNCTION rather than as a template tag
 * (`tx(ids)`), which is how the parameter blow-up was expressed. A real template
 * strings array carries `.raw`; a plain array of ids does not.
 */
function makeTx({
  projectRow,
  conversationRows,
  holdRows = [],
  /**
   * `documents` rows for files attached privately to this project's chats
   * (ADR-0047 Phase 2): `{ collection_name }`. A session
   * document's `project_id` is NULL, so no project-scoped read sees it, and its
   * files are kept in the chat's own home, not the project's.
   */
  sessionDocumentRows = [],
  /**
   * `{ collection_name }` rows: the distinct collections the project's OWN
   * documents name. A document under a restricted folder (ADR-0087) names
   * `<project collection>_r<12 hex>`, which the project's purge call does not
   * reach.
   */
  documentCollectionRows = [],
  /**
   * Hold rows to return on the Nth `legal_holds` read, so a test can place a
   * hold PART WAY through the purge. `holdRows` still covers "held from the
   * start"; this covers "held after we began", which is the case the per-step
   * re-check exists for.
   */
  holdOnCheck = {},
}) {
  const executed = []
  const expansions = []
  let holdChecks = 0
  const tx = (strings, ...values) => {
    if (!Array.isArray(strings) || !('raw' in strings)) {
      expansions.push(strings)
      return Promise.resolve([])
    }
    const text = strings.join('$').replace(/\s+/g, ' ').trim()
    executed.push({ text, values })
    if (text.startsWith('SELECT') && text.includes('legal_hold_blocks')) {
      holdChecks += 1
      return Promise.resolve(holdOnCheck[holdChecks] ?? holdRows)
    }
    if (text.startsWith('SELECT') && text.includes('FROM projects')) {
      return Promise.resolve(projectRow ? [projectRow] : [])
    }
    if (text.includes('FROM documents') && text.includes("scope = 'session'")) {
      return Promise.resolve(sessionDocumentRows)
    }
    if (text.startsWith('SELECT') && text.includes('FROM conversations')) {
      return Promise.resolve(conversationRows)
    }
    if (text.startsWith('SELECT DISTINCT collection_name FROM documents')) {
      return Promise.resolve(documentCollectionRows)
    }
    return Promise.resolve([])
  }
  return { tx, executed, expansions }
}

function makeDeps(overrides = {}) {
  return {
    backendUrl: 'http://backend:8000',
    internalToken: 'tok',
    fetchImpl: vi.fn().mockResolvedValue({ ok: true }),
    forgetHome: vi.fn().mockResolvedValue(undefined),
    eraseConversationTraces: vi.fn().mockResolvedValue({ configured: true, traces: 0, batches: 0 }),
    workos: {
      authorization: {
        deleteResourceByExternalId: vi.fn().mockResolvedValue(undefined),
      },
    },
    ...overrides,
  }
}

const entry = {
  id: 'q1',
  entity_id: 'p1',
  organization_id: 'org1',
  payload: { collectionName: 'proj_fallback' },
}

describe('purgeProject', () => {
  it('runs steps in order: backend, file service, workos, rows — project row last', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc', name: 'Alpha' },
      conversationRows: [{ id: 'c1' }, { id: 'c2' }],
    })
    const deps = makeDeps()

    await purgeProject(tx, entry, deps)

    const backendCall = deps.fetchImpl.mock.calls[0]
    expect(backendCall[0]).toBe('http://backend:8000/v1/maintenance/purge-project-resources')
    expect(JSON.parse(backendCall[1].body)).toEqual({
      collection_name: 'proj_abc',
      conversation_ids: [],
    })
    expect(deps.fetchImpl.mock.calls.slice(1).map((call) => JSON.parse(call[1].body))).toEqual([
      { collection_name: 's_c1', conversation_ids: ['c1'] },
      { collection_name: 's_c2', conversation_ids: ['c2'] },
    ])
    expect(deps.forgetHome.mock.calls).toEqual([
      ['org1', 'project.p1'],
      ['org1', 'chat.c1'],
      ['org1', 'chat.c2'],
    ])
    expect(deps.fetchImpl.mock.invocationCallOrder[0]).toBeLessThan(deps.forgetHome.mock.invocationCallOrder[0])
    expect(deps.forgetHome.mock.invocationCallOrder[0]).toBeLessThan(
      deps.workos.authorization.deleteResourceByExternalId.mock.invocationCallOrder[0],
    )
    expect(deps.workos.authorization.deleteResourceByExternalId).toHaveBeenCalledWith({
      organizationId: 'org1',
      resourceTypeSlug: 'project',
      externalId: 'p1',
      cascadeDelete: true,
    })
    const deletes = executed.filter((q) => q.text.startsWith('DELETE'))
    expect(deletes.at(-1).text).toContain('FROM projects')
  })

  it('purges everything but the FGA resource in a deployment without WorkOS', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc', name: 'Alpha' },
      conversationRows: [],
    })
    const deps = makeDeps({ workos: null })

    await purgeProject(tx, entry, deps)

    expect(deps.fetchImpl).toHaveBeenCalled()
    expect(deps.forgetHome).toHaveBeenCalledWith('org1', 'project.p1')
    expect(executed.filter((q) => q.text.startsWith('DELETE')).at(-1).text).toContain('FROM projects')
  })

  it('falls back to payload pointers when the project row is already gone', async () => {
    const { tx } = makeTx({ projectRow: null, conversationRows: [] })
    const deps = makeDeps()

    await purgeProject(tx, entry, deps)

    const body = JSON.parse(deps.fetchImpl.mock.calls[0][1].body)
    expect(body.collection_name).toBe('proj_fallback')
  })

  it('propagates backend failure without touching `app` rows', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [],
    })
    const deps = makeDeps({
      fetchImpl: vi.fn().mockResolvedValue({ ok: false, status: 502 }),
    })

    await expect(purgeProject(tx, entry, deps)).rejects.toThrow(/backend purge failed/)
    expect(executed.some((q) => q.text.startsWith('DELETE'))).toBe(false)
  })

  it('aborts before any destruction when a legal hold appears after claim (TOCTOU)', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 'c1' }],
      holdRows: [{ held: true }],
    })
    const deps = makeDeps()

    await expect(purgeProject(tx, entry, deps)).rejects.toMatchObject({
      code: LEGAL_HOLD_CODE,
    })

    expect(deps.fetchImpl).not.toHaveBeenCalled()
    expect(deps.forgetHome).not.toHaveBeenCalled()
    expect(deps.workos.authorization.deleteResourceByExternalId).not.toHaveBeenCalled()
    expect(executed.some((q) => q.text.startsWith('DELETE'))).toBe(false)
  })

  it('stops before the file service when a hold appears after the backend purge', async () => {
    const { tx } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [],
      holdOnCheck: { 2: [{ held: true }] },
    })

    const deps = makeDeps()
    await expect(purgeProject(tx, entry, deps)).rejects.toMatchObject({ code: 'LEGAL_HOLD_ACTIVE' })
    expect(deps.fetchImpl).toHaveBeenCalledTimes(1)
    expect(deps.forgetHome).not.toHaveBeenCalled()
    expect(deps.workos.authorization.deleteResourceByExternalId).not.toHaveBeenCalled()
  })

  it('fails the purge, rows intact, when the file service does not confirm', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [],
    })
    const deps = makeDeps({
      forgetHome: vi.fn().mockRejectedValue(new Error('the file service answered 503 when asked to forget project.p1')),
    })

    await expect(purgeProject(tx, entry, deps)).rejects.toThrow(/answered 503/)
    expect(deps.workos.authorization.deleteResourceByExternalId).not.toHaveBeenCalled()
    expect(executed.some((q) => q.text.startsWith('DELETE'))).toBe(false)
  })

  it('deletes the Langfuse traces of every chat of the project, before any row is deleted', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_a' }, { id: 's_b' }],
    })
    const deps = makeDeps()
    const seenDeletesAtCall = []
    deps.eraseConversationTraces.mockImplementation(async () => {
      seenDeletesAtCall.push(executed.some((q) => q.text.startsWith('DELETE')))
    })

    await purgeProject(tx, entry, deps)

    expect(deps.eraseConversationTraces.mock.calls).toEqual([['s_a'], ['s_b']])
    expect(seenDeletesAtCall).toEqual([false, false])
  })

  it('makes no Langfuse call for a project without chats', async () => {
    const { tx } = makeTx({ projectRow: { id: 'p1', collection_name: 'proj_abc' }, conversationRows: [] })
    const deps = makeDeps()
    await purgeProject(tx, entry, deps)
    expect(deps.eraseConversationTraces).not.toHaveBeenCalled()
  })

  it('fails the purge when Langfuse cannot be reached, before WorkOS and the rows, so the row retries', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_a' }],
    })
    const deps = makeDeps()
    deps.eraseConversationTraces.mockRejectedValue(new Error('Langfuse GET /api/public/v2/observations answered 503'))

    await expect(purgeProject(tx, entry, deps)).rejects.toThrow(/answered 503/)

    expect(deps.workos.authorization.deleteResourceByExternalId).not.toHaveBeenCalled()
    expect(executed.some((q) => q.text.startsWith('DELETE'))).toBe(false)
  })

  it('re-checks the hold before each chat’s trace erasure, so a hold placed part way stops the rest', async () => {
    const { tx } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_a' }, { id: 's_b' }],
      holdOnCheck: { 5: [{ held: true }] },
    })
    const deps = makeDeps()

    await expect(purgeProject(tx, entry, deps)).rejects.toMatchObject({ code: LEGAL_HOLD_CODE })

    expect(deps.eraseConversationTraces.mock.calls).toEqual([['s_a']])
  })

  it.each(['answer_contexts', 'conversation_restricted_folders', 'conversation_source_projects'])(
    'erases what %s holds of the project’s chats, before the chats it finds them by',
    async (table) => {
      const { tx, executed } = makeTx({
        projectRow: { id: 'p1', collection_name: 'proj_abc' },
        conversationRows: [{ id: 's_a' }],
      })

      await purgeProject(tx, entry, makeDeps())

      const erased = executed.findIndex((q) => q.text.startsWith(`DELETE FROM ${table} `))
      const chats = executed.findIndex((q) => q.text.startsWith('DELETE FROM conversations '))
      expect(erased).toBeGreaterThan(-1)
      expect(erased).toBeLessThan(chats)
      expect(executed[erased].values).toEqual(['org1', 'p1'])
    },
  )

  it('treats an already-deleted WorkOS resource as success (idempotency)', async () => {
    const { tx } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [],
    })
    const notFound = Object.assign(new Error('Resource not found'), { status: 404 })
    const deps = makeDeps({
      workos: {
        authorization: {
          deleteResourceByExternalId: vi.fn().mockRejectedValue(notFound),
        },
      },
    })

    await expect(purgeProject(tx, entry, deps)).resolves.toBeUndefined()
  })
})

/**
 * Files a user dropped privately into one of the project's chats (ADR-0047
 * Phase 2). The project's own steps do not reach them:
 *
 *   - the row has a NULL `project_id`;
 *   - its files are kept in the chat's home (`chat.<conversation>`), which
 *     forgetting the project's home does not cover;
 *   - its chunks are in the chat's own `s_<conversation>` collection, which the
 *     backend purge — handed only the PROJECT's collection name — never touches.
 *
 * And `DELETE FROM conversations` cascades the rows away, so after a purge the
 * bytes and the chunks would still be there with nothing naming them. These
 * tests pin that each is erased, and that a failure stops the row deletes.
 */
describe('session attachments', () => {
  const sessionEntry = {
    ...entry,
    payload: { collectionName: 'proj_fallback' },
  }

  it('purges each chat’s own collection, before any row is deleted', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_c1' }, { id: 's_c2' }],
      sessionDocumentRows: [
        { collection_name: 's_c1' },
        { collection_name: 's_c2' },
      ],
    })
    const deps = makeDeps()

    await purgeProject(tx, sessionEntry, deps)

    const collections = deps.fetchImpl.mock.calls.map(
      (call) => JSON.parse(call[1].body).collection_name,
    )
    expect(collections).toEqual(['proj_abc', 's_c1', 's_c2'])
    expect(executed.filter((q) => q.text.startsWith('DELETE'))).not.toHaveLength(0)
  })

  it('forgets the home of every chat, once, after the project’s', async () => {
    const { tx } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_c1' }, { id: 's_c2' }, { id: 's_c3' }],
      sessionDocumentRows: [
        { collection_name: 's_c1' },
        { collection_name: 's_c1_r0123456789ab' },
        { collection_name: 's_c2' },
      ],
    })
    const deps = makeDeps()

    await purgeProject(tx, sessionEntry, deps)

    expect(deps.forgetHome.mock.calls).toEqual([
      ['org1', 'project.p1'],
      ['org1', 'chat.s_c1'],
      ['org1', 'chat.s_c2'],
      ['org1', 'chat.s_c3'],
    ])
  })

  it('clears a chat that holds no attachment, for the texts the agent kept in it have no document row', async () => {
    const { tx } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_c1' }],
      sessionDocumentRows: [],
    })
    const deps = makeDeps()

    await purgeProject(tx, sessionEntry, deps)

    const collections = deps.fetchImpl.mock.calls.map((call) => JSON.parse(call[1].body).collection_name)
    expect(collections).toEqual(['proj_abc', 's_c1'])
    expect(deps.forgetHome.mock.calls).toEqual([
      ['org1', 'project.p1'],
      ['org1', 'chat.s_c1'],
    ])
  })

  it('names a chat’s collection exactly as the web app does', () => {
    for (const id of ['s_c1', 'c1']) {
      expect(sessionCollectionName(id)).toBe(appSessionCollectionName(id))
    }
  })

  it('stops between chat homes when a hold appears', async () => {
    const { tx } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_c1' }, { id: 's_c2' }],
      sessionDocumentRows: [
        { collection_name: 's_c1' },
        { collection_name: 's_c2' },
      ],
      holdOnCheck: { 8: [{ held: true }] },
    })
    const deps = makeDeps()

    await expect(purgeProject(tx, sessionEntry, deps)).rejects.toMatchObject({ code: LEGAL_HOLD_CODE })
    expect(deps.forgetHome.mock.calls).toEqual([
      ['org1', 'project.p1'],
      ['org1', 'chat.s_c1'],
    ])
  })

  it('aborts the purge, rows intact, when a chat collection cannot be erased', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_c1' }],
      sessionDocumentRows: [
        { collection_name: 's_c1' },
      ],
    })
    const deps = makeDeps({
      fetchImpl: vi
        .fn()
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok' }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'failed' }) }),
    })

    await expect(purgeProject(tx, sessionEntry, deps)).rejects.toThrow(/reported failure for collection s_c1/)

    expect(deps.forgetHome).not.toHaveBeenCalled()
    expect(deps.workos.authorization.deleteResourceByExternalId).not.toHaveBeenCalled()
    expect(executed.some((q) => q.text.startsWith('DELETE'))).toBe(false)
  })

  it('aborts the purge, rows intact, when a chat home cannot be forgotten', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_c1' }],
      sessionDocumentRows: [
        { collection_name: 's_c1' },
      ],
    })
    const deps = makeDeps({
      forgetHome: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('the file service answered 503 when asked to forget chat.s_c1')),
    })

    await expect(purgeProject(tx, sessionEntry, deps)).rejects.toThrow(/forget chat\.s_c1/)
    expect(executed.some((q) => q.text.startsWith('DELETE'))).toBe(false)
  })

  it('reads the attachments through a subquery, not N bound conversation ids', async () => {
    const conversationRows = Array.from({ length: 70_000 }, (_, i) => ({ id: `s_c${i}` }))
    const { tx, expansions, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows,
      sessionDocumentRows: [],
    })

    await purgeProject(tx, sessionEntry, makeDeps())

    expect(expansions).toEqual([])
    const read = executed.find(
      (q) => q.text.includes('FROM documents') && q.text.includes("scope = 'session'"),
    )
    expect(read).toBeDefined()
    expect(read.values).toEqual(['p1'])
    expect(read.text).toContain('IN (SELECT id FROM conversations WHERE project_id = $)')
  })

  it('stops before a chat collection when a hold appears mid-purge', async () => {
    const { tx } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_c1' }],
      sessionDocumentRows: [
        { collection_name: 's_c1' },
      ],
      holdOnCheck: { 2: [{ held: true }] },
    })
    const deps = makeDeps()

    await expect(purgeProject(tx, sessionEntry, deps)).rejects.toMatchObject({
      code: LEGAL_HOLD_CODE,
    })
    expect(deps.fetchImpl).toHaveBeenCalledTimes(1)
  })
})

describe('restricted folder collections', () => {
  const RESTRICTED_A = 'proj_abc_r0123456789ab'
  const RESTRICTED_B = 'proj_abc_rfedcba987654'

  function restrictedTx(overrides = {}) {
    return makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_abc' },
      conversationRows: [{ id: 's_c1' }],
      documentCollectionRows: [
        { collection_name: 'proj_abc' },
        { collection_name: RESTRICTED_A },
        { collection_name: RESTRICTED_B },
      ],
      ...overrides,
    })
  }

  it('purges every collection the project documents name, the project’s own once', async () => {
    const { tx, executed } = restrictedTx()
    const deps = makeDeps()

    await purgeProject(tx, entry, deps)

    const bodies = deps.fetchImpl.mock.calls.map((call) => JSON.parse(call[1].body))
    expect(bodies).toEqual([
      { collection_name: 'proj_abc', conversation_ids: [] },
      { collection_name: 's_c1', conversation_ids: ['s_c1'] },
      { collection_name: RESTRICTED_A, conversation_ids: [] },
      { collection_name: RESTRICTED_B, conversation_ids: [] },
    ])
    const read = executed.find((q) => q.text.startsWith('SELECT DISTINCT collection_name FROM documents'))
    expect(read.values).toEqual(['p1'])
  })

  it('reads them while the document rows still exist', async () => {
    const { tx, executed } = restrictedTx()

    await purgeProject(tx, entry, makeDeps())

    const read = executed.findIndex((q) => q.text.startsWith('SELECT DISTINCT collection_name FROM documents'))
    const firstDelete = executed.findIndex((q) => q.text.startsWith('DELETE'))
    expect(read).toBeGreaterThanOrEqual(0)
    expect(read).toBeLessThan(firstDelete)
  })

  it('aborts the purge, rows intact, when a restricted collection cannot be erased', async () => {
    const { tx, executed } = restrictedTx()
    const deps = makeDeps({
      fetchImpl: vi
        .fn()
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok' }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok' }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'failed' }) }),
    })

    await expect(purgeProject(tx, entry, deps)).rejects.toThrow(
      new RegExp(`reported failure for collection ${RESTRICTED_A}`),
    )
    expect(deps.forgetHome).not.toHaveBeenCalled()
    expect(deps.workos.authorization.deleteResourceByExternalId).not.toHaveBeenCalled()
    expect(executed.some((q) => q.text.startsWith('DELETE'))).toBe(false)
  })

  it('stops before a restricted collection when a hold appears mid-purge', async () => {
    const { tx } = restrictedTx({ holdOnCheck: { 3: [{ held: true }] } })
    const deps = makeDeps()

    await expect(purgeProject(tx, entry, deps)).rejects.toMatchObject({ code: LEGAL_HOLD_CODE })
    expect(deps.fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('does not erase a chat’s collection twice', async () => {
    const { tx } = restrictedTx({
      sessionDocumentRows: [{ collection_name: 's_c1' }],
      documentCollectionRows: [{ collection_name: 's_c1' }, { collection_name: RESTRICTED_A }],
    })
    const deps = makeDeps()

    await purgeProject(tx, entry, deps)

    const collections = deps.fetchImpl.mock.calls.map((call) => JSON.parse(call[1].body).collection_name)
    expect(collections).toEqual(['proj_abc', 's_c1', RESTRICTED_A])
  })
})

describe('collaboration rows', () => {
  it('purges grants, mention requests and inbox items BEFORE the conversations they point at', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_p1' },
      conversationRows: [{ id: 'c1' }, { id: 'c2' }],
    })

    await purgeProject(tx, entry, makeDeps())

    const deletes = executed.filter((call) => call.text.startsWith('DELETE'))
    const table = (name) => deletes.findIndex((call) => call.text.includes(name))

    expect(table('inbox_items')).toBeGreaterThanOrEqual(0)
    expect(deletes.find((call) => call.text.includes("inbox_items WHERE resource_type = 'project'"))?.values).toEqual(['p1'])
    expect(table('mention_requests')).toBeGreaterThanOrEqual(0)
    expect(table('resource_shares')).toBeGreaterThanOrEqual(0)
    expect(table('resource_assignments')).toBeGreaterThanOrEqual(0)
    for (const name of [
      'inbox_items',
      'mention_requests',
      'resource_shares',
      'resource_assignments',
    ]) {
      expect(table(name)).toBeLessThan(table('DELETE FROM conversations'))
    }
  })

  it('expresses the conversation set as a subquery, not as N bound parameters', async () => {
    const conversationRows = Array.from({ length: 70_000 }, (_, i) => ({ id: `c${i}` }))
    const { tx, executed, expansions } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_p1' },
      conversationRows,
    })

    await purgeProject(tx, entry, makeDeps())

    expect(expansions).toEqual([])

    const conversationDeletes = executed.filter(
      (call) =>
        call.text.startsWith('DELETE') &&
        call.text.includes("resource_type = 'conversation'") &&
        ['inbox_items', 'mention_requests', 'resource_shares'].some((name) =>
          call.text.includes(name),
        ),
    )
    expect(conversationDeletes).toHaveLength(3)
    for (const call of conversationDeletes) {
      expect(call.values).toEqual(['p1'])
      expect(call.text).toContain('IN (SELECT id FROM conversations WHERE project_id = $)')
    }

    const documentDeletes = executed.filter(
      (call) =>
        call.text.startsWith('DELETE') &&
        call.text.includes("resource_type = 'document'") &&
        ['inbox_items', 'mention_requests', 'resource_shares', 'resource_assignments'].some(
          (name) => call.text.includes(name),
        ),
    )
    expect(documentDeletes).toHaveLength(4)
    for (const call of documentDeletes) {
      expect(call.values).toEqual(['p1'])
      expect(call.text).toContain('IN (SELECT id::text FROM documents WHERE project_id = $)')
    }
  })

  it('still issues the collaboration deletes when the gathered snapshot was empty', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_p1' },
      conversationRows: [],
    })

    await purgeProject(tx, entry, makeDeps())

    const deletes = executed.filter((call) => call.text.startsWith('DELETE'))
    for (const name of [
      'inbox_items',
      'mention_requests',
      'resource_shares',
      'resource_assignments',
    ]) {
      expect(deletes.some((call) => call.text.includes(name))).toBe(true)
    }
  })
})

describe('background jobs', () => {
  it('erases the project’s queued jobs, in its own organization, before the project row goes', async () => {
    const { tx, executed } = makeTx({
      projectRow: { id: 'p1', collection_name: 'proj_p1' },
      conversationRows: [],
    })

    await purgeProject(tx, entry, makeDeps())

    const deletes = executed.filter((call) => call.text.startsWith('DELETE'))
    const jobs = deletes.findIndex((call) => call.text.includes('DELETE FROM bff_job_queue'))
    expect(jobs).toBeGreaterThanOrEqual(0)
    expect(jobs).toBeLessThan(deletes.findIndex((call) => call.text.startsWith('DELETE FROM projects')))
    expect(deletes[jobs].values).toEqual([entry.organization_id, 'p1'])
  })
})
