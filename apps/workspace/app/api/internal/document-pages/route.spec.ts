/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn() }))
vi.mock('@/lib/sheets/service', () => ({ readDocumentSheets: vi.fn() }))

import { readDocumentSheets } from '@/lib/sheets/service'
import { GET } from './route'

const DOC_ID = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'

describe('GET /api/internal/document-pages', () => {
  const sheetsOf = (query: string, token: string | null = 'test-token') =>
    GET(
      new Request(`http://localhost/api/internal/document-pages?${query}`, {
        headers: token ? { 'x-internal-token': token } : {},
      })
    )

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.mocked(readDocumentSheets).mockResolvedValue({
      sheets: [{ page: 1, kind: 'drawing', drawingNumber: 'EP-03', revisionIndex: 'C', scale: '1:100' }],
    })
  })

  it('refuses a caller without the internal token and a query without its organization', async () => {
    expect((await sheetsOf(`organizationId=org_1&documentId=${DOC_ID}`, null)).status).toBe(403)
    expect((await sheetsOf(`documentId=${DOC_ID}`)).status).toBe(400)
    expect(readDocumentSheets).not.toHaveBeenCalled()
  })
})
