/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    email: 'a@example.test',
    role: 'member',
    permissions: [],
  }),
}))
vi.mock('@/lib/documents/version-content', () => ({ streamVersionFile: vi.fn() }))
vi.mock('@/lib/documents/document-delivery', () => ({
  streamDocumentFile: vi.fn(),
}))
import { streamVersionFile } from '@/lib/documents/version-content'
import { GET } from './route'

const call = (query = '') =>
  GET(new Request(`https://grid.test/api/documents/doc_1/file?versionId=ver_1${query}`) as unknown as NextRequest, {
    params: Promise.resolve({ id: 'doc_1' }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(streamVersionFile).mockResolvedValue(new Response('bytes', { headers: { 'Content-Type': 'application/pdf' } }))
})

describe('GET /api/documents/[id]/file?versionId=', () => {
  it('streams the version the service resolved, for the session, inline by default', async () => {
    const response = await call()

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('bytes')
    expect(streamVersionFile).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_1', organizationId: 'org_1' }),
      'doc_1',
      'ver_1',
      { download: false },
    )
  })
})
