/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue(null),
}))

vi.mock('@/lib/proxy/collection-authz', () => ({
  parseQueryContext: vi.fn(() => ({})),
  resolveRequestContext: vi.fn((searchParams: URLSearchParams, body?: Record<string, unknown>) => ({
    projectId:
      (typeof body?.projectId === 'string' ? body.projectId : undefined) ??
      searchParams.get('projectId') ??
      undefined,
  })),
}))

vi.mock('@/lib/conversation-context', () => ({
  resolveConversationScope: vi.fn().mockResolvedValue({
    kind: 'run',
    conversationId: null,
    projectId: null,
    projectCollectionName: null,
    shelves: [],
    restrictedCollections: [],
    verifiedConversationId: null,
    projectReadOnly: false,
  }),
}))

vi.mock('@/lib/projects/repository', () => ({
  findProjectTenancy: vi.fn(async () => ({ organizationId: 'org_1', deletedAt: null, status: 'active' })),
}))

import { DELETE, GET, POST } from './route'
import { requireAuthorizedSession } from '@/lib/auth/require-auth'
import { resolveConversationScope } from '@/lib/conversation-context'
import type { ConversationScope } from '@/lib/conversation-context/resolve'
import type { ScopedCollection } from '@/lib/retrieval-scope/collection-scope'
import { verifyRequestContextEnvelope } from '@/lib/request-context'

const mockResolveConversationScope = vi.mocked(resolveConversationScope)

interface BuiltScope {
  scopedCollections: ScopedCollection[]
  projectId?: string
  verifiedConversationId?: string
  projectReadOnly?: boolean
  [key: string]: unknown
}


function asScope(built: BuiltScope): ConversationScope {
  return {
    kind: 'run',
    conversationId: null,
    audience: { row: { exists: false, projectId: null, createdBy: null, visibility: 'private', grantees: [], version: null }, solo: false, version: null },
    projectId: built.projectId ?? null,
    projectCollectionName: null,
    shelves: built.scopedCollections,
    restrictedCollections: [],
    verifiedConversationId: built.verifiedConversationId ?? null,
    projectReadOnly: built.projectReadOnly ?? false,
  }
}



const originalRequireAuth = process.env.REQUIRE_AUTH
const originalInternalToken = process.env.INTERNAL_API_TOKEN

const getRequest = (url: string, headers: Record<string, string> = {}): Request =>
  new Request(url, { method: 'GET', headers })

const postRequest = (url: string, body?: unknown): Request =>
  new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })

const streamParams = (path: string[]) => ({ params: Promise.resolve({ path }) })
const postParams = (path: string[]) => ({ params: Promise.resolve({ path }) })

describe('/api/jobs/async/[...path] proxy — SSE reconnection resume', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', undefined)
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('data: {}\n\n', {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    )
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (originalRequireAuth === undefined) {
      vi.stubEnv('REQUIRE_AUTH', undefined)
    } else {
      vi.stubEnv('REQUIRE_AUTH', originalRequireAuth)
    }
  })

  it('routes a stream reconnect with a Last-Event-ID header to the /stream/{last_event_id} endpoint', async () => {
    const res = await GET(
      getRequest('https://grid.example/api/jobs/async/job/job-1/stream', { 'Last-Event-ID': '42' }),
      streamParams(['job', 'job-1', 'stream'])
    )

    expect(res.status).toBe(200)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/v1/jobs/async/job/job-1/stream/42')
  })

  it('streams from the beginning when no Last-Event-ID header is present', async () => {
    const res = await GET(
      getRequest('https://grid.example/api/jobs/async/job/job-1/stream'),
      streamParams(['job', 'job-1', 'stream'])
    )

    expect(res.status).toBe(200)
    const upstreamUrl = String(fetchSpy.mock.calls[0][0])
    expect(upstreamUrl).toMatch(/\/v1\/jobs\/async\/job\/job-1\/stream$/)
  })

  it('ignores a non-numeric Last-Event-ID header (backend event ids are integers)', async () => {
    await GET(
      getRequest('https://grid.example/api/jobs/async/job/job-1/stream', {
        'Last-Event-ID': 'abc; DROP TABLE',
      }),
      streamParams(['job', 'job-1', 'stream'])
    )

    const upstreamUrl = String(fetchSpy.mock.calls[0][0])
    expect(upstreamUrl).toMatch(/\/v1\/jobs\/async\/job\/job-1\/stream$/)
  })

  it('does not append the header to an explicit /stream/{id} resume request', async () => {
    await GET(
      getRequest('https://grid.example/api/jobs/async/job/job-1/stream/7', {
        'Last-Event-ID': '42',
      }),
      streamParams(['job', 'job-1', 'stream', '7'])
    )

    const upstreamUrl = String(fetchSpy.mock.calls[0][0])
    expect(upstreamUrl).toMatch(/\/v1\/jobs\/async\/job\/job-1\/stream\/7$/)
  })

  it('leaves non-stream requests untouched by the Last-Event-ID header', async () => {
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ job_id: 'job-1', status: 'running', error: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    await GET(
      getRequest('https://grid.example/api/jobs/async/job/job-1', { 'Last-Event-ID': '42' }),
      streamParams(['job', 'job-1'])
    )

    const upstreamUrl = String(fetchSpy.mock.calls[0][0])
    expect(upstreamUrl).toMatch(/\/v1\/jobs\/async\/job\/job-1$/)
  })
})

describe('/api/jobs/async/[...path] proxy — signed X-Request-Context envelope', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>

  const session = {
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'user@app.example',
    name: 'Test User',
    accessToken: 'token-abc',
    organizationMembershipId: 'membership-1',
    role: 'member',
    permissions: [] as string[],
    featureFlags: [] as string[],
  }

  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    vi.mocked(requireAuthorizedSession).mockResolvedValue(session)
    mockResolveConversationScope.mockResolvedValue(asScope({
      headerValue: 'scope',
      scope: ['base_corpus', 'proj_abc'],
      scopedCollections: [{ collection: 'base_corpus', shelf: 'base' }, { collection: 'proj_abc', shelf: 'project' }],
      projectId: 'proj-1',
      projectCollectionName: 'proj_abc',
      conversationId: undefined,
      verifiedConversationId: undefined,
      restrictedCollections: [],
    }))
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ job_id: 'job-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (originalRequireAuth === undefined) {
      vi.stubEnv('REQUIRE_AUTH', undefined)
    } else {
      vi.stubEnv('REQUIRE_AUTH', originalRequireAuth)
    }
    if (originalInternalToken === undefined) {
      vi.stubEnv('INTERNAL_API_TOKEN', undefined)
    } else {
      vi.stubEnv('INTERNAL_API_TOKEN', originalInternalToken)
    }
  })

  it('attaches an unsigned envelope carrying org/user/project/scope when no internal token is configured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', undefined)

    const res = await GET(
      getRequest('https://grid.example/api/jobs/async/job/job-1?projectId=proj-1'),
      streamParams(['job', 'job-1'])
    )

    expect(res.status).toBe(200)
    const init = fetchSpy.mock.calls[0][1] as RequestInit
    const headers = init.headers as Record<string, string>
    expect(headers['X-Request-Context']).toBeDefined()
    expect(headers['X-Request-Context-Sig']).toBeUndefined()

    const decoded = JSON.parse(
      Buffer.from(headers['X-Request-Context'], 'base64url').toString('utf8')
    )
    expect(decoded).toEqual({
      organizationId: 'org-1',
      userId: 'user-1',
      projectId: 'proj-1',
      collectionScope: [
        { collection: 'base_corpus', shelf: 'base' },
        { collection: 'proj_abc', shelf: 'project' },
      ],
      issuedAt: expect.any(Number),
      requester: { name: 'Test User', email: 'user@app.example', organizationName: null },
      contextKind: 'run',
    })
  })

  it('signs the envelope when INTERNAL_API_TOKEN is configured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-secret')

    const res = await GET(
      getRequest('https://grid.example/api/jobs/async/job/job-1?projectId=proj-1'),
      streamParams(['job', 'job-1'])
    )

    expect(res.status).toBe(200)
    const init = fetchSpy.mock.calls[0][1] as RequestInit
    const headers = init.headers as Record<string, string>
    expect(headers['X-Request-Context-Sig']).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('/api/jobs/async/[...path] proxy — every method carries the signed envelope (ADR-0084)', () => {
  const SECRET = 'test-secret' // pragma: allowlist secret
  let fetchSpy: ReturnType<typeof vi.spyOn>

  const session = {
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'user@app.example',
    name: 'Test User',
    accessToken: 'token-abc',
    organizationMembershipId: 'membership-1',
    role: 'member',
    permissions: [] as string[],
    featureFlags: [] as string[],
  }

  const sentHeaders = (call = 0): Record<string, string> =>
    (fetchSpy.mock.calls[call][1] as RequestInit).headers as Record<string, string>

  const verifiedEnvelope = (call = 0) => {
    const headers = sentHeaders(call)
    return verifyRequestContextEnvelope(
      headers['X-Request-Context'],
      headers['X-Request-Context-Sig'],
      SECRET
    )
  }

  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
    vi.mocked(requireAuthorizedSession).mockResolvedValue(session)
    mockResolveConversationScope.mockResolvedValue(asScope({
      headerValue: 'scope',
      scope: ['base_corpus', 'proj_abc'],
      scopedCollections: [
        { collection: 'base_corpus', shelf: 'base' },
        { collection: 'proj_abc', shelf: 'project' },
      ],
      projectId: 'proj-1',
      projectCollectionName: 'proj_abc',
      conversationId: 'conv-1',
      verifiedConversationId: 'conv-1',
      restrictedCollections: [],
    }))
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ job_id: 'job-1', status: 'running' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    )
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (originalRequireAuth === undefined) vi.stubEnv('REQUIRE_AUTH', undefined)
    else vi.stubEnv('REQUIRE_AUTH', originalRequireAuth)
    if (originalInternalToken === undefined) vi.stubEnv('INTERNAL_API_TOKEN', undefined)
    else vi.stubEnv('INTERNAL_API_TOKEN', originalInternalToken)
  })

  it.each([
    [['job', 'job-1']],
    [['job', 'job-1', 'stream']],
    [['job', 'job-1', 'report']],
    [['job', 'job-1', 'state']],
  ])('signs the checked project and conversation on GET %j', async (path) => {
    await GET(getRequest(`https://grid.example/api/jobs/async/${path.join('/')}?projectId=proj-1`), streamParams(path))

    expect(verifiedEnvelope()).toMatchObject({
      organizationId: 'org-1',
      userId: 'user-1',
      projectId: 'proj-1',
      conversationId: 'conv-1',
    })
    const payload = JSON.parse(Buffer.from(sentHeaders()['X-Request-Context'], 'base64url').toString('utf8'))
    expect(payload.collectionScope).toContainEqual({ collection: 'proj_abc', shelf: 'project' })
    expect(sentHeaders().Authorization).toBe('Bearer token-abc')
  })

  it('signs it on DELETE', async () => {
    await DELETE(
      new Request('https://grid.example/api/jobs/async/job/job-1/cancel?projectId=proj-1', { method: 'DELETE' }),
      postParams(['job', 'job-1', 'cancel'])
    )

    expect(verifiedEnvelope()).toMatchObject({ organizationId: 'org-1', userId: 'user-1', projectId: 'proj-1' })
  })

  it('signs a cancel’s `?projectId=`', async () => {
    await POST(
      postRequest('https://grid.example/api/jobs/async/job/job-1/cancel?projectId=proj-1'),
      postParams(['job', 'job-1', 'cancel'])
    )

    expect(resolveConversationScope).toHaveBeenCalledWith(session, { projectId: 'proj-1', conversationId: undefined, kind: 'run' })
    expect(verifiedEnvelope()).toMatchObject({ projectId: 'proj-1' })
  })

  it('signs nothing as a conversation the context module did not find and authorize', async () => {
    mockResolveConversationScope.mockResolvedValue(asScope({
      headerValue: 'scope',
      scope: ['base_corpus', 's_conv-new'],
      scopedCollections: [{ collection: 'base_corpus', shelf: 'base' }],
      projectId: undefined,
      projectCollectionName: undefined,
      conversationId: 'conv-new',
      verifiedConversationId: undefined,
      restrictedCollections: [],
    }))

    await GET(getRequest('https://grid.example/api/jobs/async/job/job-1?conversationId=conv-new'), streamParams(['job', 'job-1']))

    expect(verifiedEnvelope()?.conversationId).toBeNull()
  })

  it('no longer starts a run: a submission is refused and nothing reaches the backend', async () => {
    const res = await POST(
      postRequest('https://grid.example/api/jobs/async/submit', { agent_type: 'deep_research' }),
      postParams(['submit'])
    )

    expect(res.status).toBe(404)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('lists no runs: the run ledger behind /api/projects/{projectId}/runs is the one list', async () => {
    const res = await GET(getRequest('https://grid.example/api/jobs/async/jobs?projectId=proj-1'), streamParams(['jobs']))

    expect(res.status).toBe(404)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('/api/jobs/async/[...path] proxy — a cancel the backend refuses because the run ended (#632)', () => {
  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', undefined)
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (originalRequireAuth !== undefined) vi.stubEnv('REQUIRE_AUTH', originalRequireAuth)
  })

  it.each(['success', 'failure'])('warns, never errors, for a job already at %s', async (terminal) => {
    const detail = `{"detail":"Job not cancellable: job-1 (status: ${terminal})"}`
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(detail, { status: 400 }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const res = await POST(postRequest('https://grid.example/api/jobs/async/job/job-1/cancel'), postParams(['job', 'job-1', 'cancel']))

    expect(res.status).toBe(400)
    expect(error).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('cancel race'), expect.stringContaining(terminal))
  })

  it('still errors for any other backend refusal', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"detail":"boom"}', { status: 500 }))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await POST(postRequest('https://grid.example/api/jobs/async/job/job-1/cancel'), postParams(['job', 'job-1', 'cancel']))

    expect(error).toHaveBeenCalledWith(expect.stringContaining('POST backend error'), 500, '{"detail":"boom"}')
  })
})

describe('/api/jobs/async/[...path] proxy — a run’s documents have one door (ADR-0055, ADR-0087)', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', undefined)
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }))
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (originalRequireAuth !== undefined) vi.stubEnv('REQUIRE_AUTH', originalRequireAuth)
  })

  it.each([
    [['job', 'job-1', 'documents']],
    [['job', 'job-1', 'documents', '']],
    [['job', 'job-1', 'x', '..', 'documents']],
    [['job', 'job-1', 'x/../documents']],
  ])('refuses %j without calling the backend, and names the run route', async (path) => {
    const res = await POST(
      postRequest('https://grid.example/api/jobs/async/job/job-1/documents?projectId=project-1', {
        name: 'Abmahnung_Meier_2026.pdf',
        title: 'Abmahnung Meier',
      }),
      postParams(path)
    )

    expect(res.status).toBe(404)
    expect((await res.json()).error.message).toContain('/api/projects/{projectId}/runs/{runId}/documents')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each(['cancel', 'write-now'])('still forwards %s', async (action) => {
    const res = await POST(
      postRequest(`https://grid.example/api/jobs/async/job/job-1/${action}?projectId=project-1`),
      postParams(['job', 'job-1', action])
    )
    expect(res.status).toBe(200)
    expect(String(fetchSpy.mock.calls[0][0])).toContain(`/v1/jobs/async/job/job-1/${action}`)
  })
})
