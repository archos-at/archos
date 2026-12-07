/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/documents/document-storage-keys', () => ({
  presignDocumentImageUpload: vi.fn(),
}))

import { POST } from './route'
import { presignDocumentImageUpload } from '@/lib/documents/document-storage-keys'

const DOC_ID = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'

const request = (body: unknown, token: string | null = 'test-token'): Request =>
  new Request('http://localhost/api/internal/document-image-upload-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-grid-internal-token': token } : {}) },
    body: JSON.stringify(body),
  })

const validBody = { documentId: DOC_ID, collection: 'proj_1', imageIndex: 3 }

describe('POST /api/internal/document-image-upload-url', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
  })

  it('rejects when the token is missing or wrong', async () => {
    expect((await POST(request(validBody, null))).status).toBe(403)
    expect((await POST(request(validBody, 'wrong'))).status).toBe(403)
    expect(presignDocumentImageUpload).not.toHaveBeenCalled()
  })

  it('fails closed when the token is unconfigured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', undefined)
    expect((await POST(request(validBody))).status).toBe(503)
  })

  it('404s when the service cannot place the image', async () => {
    vi.mocked(presignDocumentImageUpload).mockResolvedValue(null)
    expect((await POST(request(validBody))).status).toBe(404)
    expect(vi.mocked(presignDocumentImageUpload).mock.calls[0]).toEqual([DOC_ID, 'proj_1', 3, undefined])
  })

  it('forwards organizationId to the service when the body carries one', async () => {
    vi.mocked(presignDocumentImageUpload).mockResolvedValue(null)
    await POST(request({ ...validBody, collection: 'archiv_org_1', organizationId: 'org_1' }))
    expect(vi.mocked(presignDocumentImageUpload).mock.calls[0]).toEqual([DOC_ID, 'archiv_org_1', 3, 'org_1'])
  })
})
