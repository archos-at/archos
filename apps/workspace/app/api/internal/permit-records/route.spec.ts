/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn() }))
vi.mock('@/lib/permits/service', () => ({ storePermitRecord: vi.fn() }))

import { storePermitRecord } from '@/lib/permits/service'
import { POST } from './route'

const DOC_ID = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'

const record = {
  kind: 'information_request',
  authority: 'Magistratsabteilung 37',
  municipality: 'Wien',
  federalState: 'vienna',
  issuedOn: '2020-03-14',
  reference: 'MA37/123456/2020',
  requirements: [
    { kind: 'information_request', content: 'Statischer Nachweis vorzulegen.', evidence: 'Gutachten', legalBasis: '§ 13 Abs. 3 AVG', page: 2 },
  ],
}

const body = (overrides: Record<string, unknown> = {}) => ({
  organizationId: 'org_1',
  documentId: DOC_ID,
  collection: 'proj_1',
  fileName: 'Baubescheid_Baden_2020.pdf',
  model: 'summary-model',
  record,
  ...overrides,
})

const request = (payload: unknown, token: string | null = 'test-token') =>
  new Request('http://localhost/api/internal/permit-records', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-grid-internal-token': token } : {}) },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })

describe('POST /api/internal/permit-records', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.mocked(storePermitRecord).mockResolvedValue({ stored: true, requirements: 1 })
  })

  it('rejects when the token is missing or wrong', async () => {
    expect((await POST(request(body(), null))).status).toBe(403)
    expect((await POST(request(body(), 'wrong'))).status).toBe(403)
    expect(storePermitRecord).not.toHaveBeenCalled()
  })

  it('fails closed when the token is unconfigured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', undefined)
    expect((await POST(request(body()))).status).toBe(503)
    expect(storePermitRecord).not.toHaveBeenCalled()
  })

  it('reads a worker that has not rolled yet: its `bundesland` becomes the federal state', async () => {
    const { federalState: _current, ...rest } = record
    void _current

    const response = await POST(request(body({ record: { ...rest, bundesland: 'wien' } })))

    expect(response.status).toBe(200)
    expect(storePermitRecord).toHaveBeenCalledWith(body())
  })

  it('accepts a delete with no model, as the worker sends it when a document is re-typed', async () => {
    const response = await POST(request(body({ record: null, model: '' })))
    expect(response.status).toBe(200)
    expect(storePermitRecord).toHaveBeenCalledWith(body({ record: null, model: '' }))
  })
})
