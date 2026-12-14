/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/documents/repository', () => ({
  listDocumentIdsInCollection: vi.fn(),
}))

import { GET } from './route'
import { getTenantContext } from '@/lib/db/tenant-context'
import { listDocumentIdsInCollection } from '@/lib/documents/repository'

const request = (query = '?collection=proj_1', token: string | null = 'test-token'): Request =>
  new Request(`http://localhost/api/internal/document-ids${query}`, {
    headers: token ? { 'x-internal-token': token } : {},
  })

describe('GET /api/internal/document-ids', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
  })

  it('rejects when the token is missing or wrong', async () => {
    expect((await GET(request(undefined, null))).status).toBe(403)
    expect((await GET(request(undefined, 'wrong'))).status).toBe(403)
    expect(listDocumentIdsInCollection).not.toHaveBeenCalled()
  })

  it('fails closed when the token is unconfigured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', undefined)
    expect((await GET(request())).status).toBe(503)
  })

  it('answers 200 with no documents for a collection nobody knows, never a 404 the backend could take for a missing route', async () => {
    vi.mocked(listDocumentIdsInCollection).mockResolvedValue([])
    const res = await GET(request('?collection=proj_unknown'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ documents: [] })
  })

  it('narrows to the organization the query names, read as the ingestion reader so a personal shelf is listed', async () => {
    let seen: unknown = null
    vi.mocked(listDocumentIdsInCollection).mockImplementation(async () => {
      seen = getTenantContext()
      return []
    })
    await GET(request('?collection=personal_org_1&organizationId=org_1'))
    expect(vi.mocked(listDocumentIdsInCollection).mock.calls[0]).toEqual(['personal_org_1', 'org_1'])
    expect(seen).toMatchObject({ kind: 'tenant', organizationId: 'org_1', userId: null, systemReader: 'ingestion' })
  })

  it('does not answer an empty list when the lookup fails', async () => {
    vi.mocked(listDocumentIdsInCollection).mockRejectedValue(new Error('db down'))
    expect((await GET(request())).status).toBe(500)
  })
})
