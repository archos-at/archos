/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/drawing-symbol-sorting/repository', () => ({
  findSortableVersion: vi.fn(),
  replaceSymbolSorting: vi.fn(async () => undefined),
}))
vi.mock('@/lib/db/tenant-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/tenant-context')>()),
  withTenant: vi.fn(async (_scope: unknown, run: () => Promise<unknown>) => run()),
}))

import { POST } from './route'
import { withTenant } from '@/lib/db/tenant-context'
import { INTERNAL_TOKEN_HEADER } from '@/lib/internal-auth'
import { findSortableVersion, replaceSymbolSorting } from '@/lib/drawing-symbol-sorting/repository'
import { REQUEST_CONTEXT_HEADER_NAMES, buildRequestContextEnvelope } from '@/lib/request-context'

const DOCUMENT = '11111111-1111-4111-8111-111111111111'
const VERSION = '22222222-2222-4222-8222-222222222222'
const FOREIGN_VERSION = '33333333-3333-4333-8333-333333333333'

function envelope(collectionScope = ['proj_1']): Record<string, string> {
  const { header, signature } = buildRequestContextEnvelope(
    { organizationId: 'org_1', userId: 'user_asker', projectId: 'p1', collectionScope, conversationId: 's_conv_1', issuedAt: Date.now() },
    'test-token'
  )
  return {
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT]: header,
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]: signature ?? '',
  }
}

const SORTING = {
  kinds: [
    { name: 'Steckdose', looks: 'a circle with two lines', role: 'counted' as const },
    { name: 'Schnittlinie', looks: 'a dashed line with arrows', role: 'mark' as const },
  ],
  groups: [
    { fingerprint: 'fp-a', nothing: 0.1, shares: { Steckdose: 0.9 } },
    { fingerprint: 'fp-b', nothing: 0.6, shares: { Steckdose: 0.2, Schnittlinie: 0.2 } },
  ],
}

const body = (extra: Record<string, unknown> = {}) => ({ documentId: DOCUMENT, versionId: VERSION, page: 3, ...SORTING, ...extra })

const post = (payload: unknown, headers: Record<string, string> = envelope(), token: string | null = 'test-token') =>
  POST(
    new Request('http://localhost/api/internal/drawing-symbol-sorting', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { [INTERNAL_TOKEN_HEADER]: token } : {}), ...headers },
      body: JSON.stringify(payload),
    })
  )

describe('POST /api/internal/drawing-symbol-sorting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.mocked(findSortableVersion).mockImplementation(async (_organizationId, documentId, versionId) =>
      documentId === DOCUMENT && versionId === VERSION ? { collectionName: 'proj_1' } : null
    )
  })

  it('stores the sorting of the page of that version, in the signed organization, read as the asker', async () => {
    const res = await post(body())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ stored: true, kinds: 2, groups: 2 })
    expect(vi.mocked(withTenant).mock.calls[0][0]).toEqual({ organizationId: 'org_1', userId: 'user_asker' })
    expect(vi.mocked(findSortableVersion).mock.calls[0]).toEqual(['org_1', DOCUMENT, VERSION, { kind: 'member', userId: 'user_asker' }])
    expect(vi.mocked(replaceSymbolSorting).mock.calls[0]).toEqual([
      { organizationId: 'org_1', documentId: DOCUMENT, versionId: VERSION, page: 3 },
      SORTING,
    ])
  })

  it('hands every write the whole page, so a second one replaces the first, an empty one included', async () => {
    await post(body())
    const res = await post(body({ kinds: [SORTING.kinds[0]], groups: [] }))
    expect(await res.json()).toEqual({ stored: true, kinds: 1, groups: 0 })
    expect(vi.mocked(replaceSymbolSorting).mock.calls[1][1]).toEqual({ kinds: [SORTING.kinds[0]], groups: [] })
  })

  it('refuses a document the asker may not see as the unknown one, and stores nothing', async () => {
    vi.mocked(findSortableVersion).mockResolvedValue(null)
    expect((await post(body())).status).toBe(404)
    expect(replaceSymbolSorting).not.toHaveBeenCalled()
  })

  it('refuses a version of another document', async () => {
    expect((await post(body({ versionId: FOREIGN_VERSION }))).status).toBe(404)
    expect(replaceSymbolSorting).not.toHaveBeenCalled()
  })

  it("refuses a document outside the turn's signed scope", async () => {
    expect((await post(body(), envelope(['proj_other']))).status).toBe(404)
    expect(replaceSymbolSorting).not.toHaveBeenCalled()
  })

  it('rejects a share that names no kind, a kind named twice and a fingerprint given twice', async () => {
    const unknownShare = { ...SORTING.groups[0], shares: { Lampe: 0.5 } }
    expect((await post(body({ groups: [unknownShare] }))).status).toBe(400)
    const twice = [SORTING.kinds[0], { ...SORTING.kinds[1], name: 'STECKDOSE' }]
    expect((await post(body({ kinds: twice, groups: [] }))).status).toBe(400)
    expect((await post(body({ groups: [SORTING.groups[0], SORTING.groups[0]] }))).status).toBe(400)
    expect(findSortableVersion).not.toHaveBeenCalled()
  })

  it('rejects shares outside 0..1, a page below 1, too many kinds and a name too long', async () => {
    expect((await post(body({ groups: [{ fingerprint: 'fp', nothing: 1.5, shares: {} }] }))).status).toBe(400)
    expect((await post(body({ page: 0 }))).status).toBe(400)
    const many = Array.from({ length: 81 }, (_, index) => ({ name: `k${index}`, looks: '', role: 'counted' }))
    expect((await post(body({ kinds: many, groups: [] }))).status).toBe(400)
    expect((await post(body({ kinds: [{ name: 'x'.repeat(61), looks: '', role: 'asked' }], groups: [] }))).status).toBe(400)
    expect(replaceSymbolSorting).not.toHaveBeenCalled()
  })

  it('refuses a call without the signed envelope, or without the token', async () => {
    expect((await post(body(), {})).status).toBe(401)
    expect((await post(body(), envelope(), null)).status).toBe(403)
    expect(replaceSymbolSorting).not.toHaveBeenCalled()
  })
})
