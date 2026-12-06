/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({ userId: 'user-1', organizationId: 'org-1', email: 'a@example.test', role: 'member' }),
}))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ refuseLicensedFileForAgent: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/documents/document-delivery', () => ({ getDocumentDownload: vi.fn() }))

import { GET } from './route'
import { getDocumentDownload } from '@/lib/documents/document-delivery'

const SIGNED = 'https://storage.example.test/plan.pdf?signature=abc'
const call = (query: string) =>
  GET(new NextRequest(`http://localhost/api/documents/doc-1/download${query}`), { params: Promise.resolve({ id: 'doc-1' }) })

describe('GET /api/documents/{id}/download', () => {
  beforeEach(() => {
    vi.mocked(getDocumentDownload).mockResolvedValue({ downloadUrl: SIGNED, filename: 'plan.pdf', contentType: 'application/pdf', fileSize: 10 })
  })

  it('answers the presigned URL as JSON', async () => {
    const response = await call('')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ downloadUrl: SIGNED })
  })

  it('with redirect=1, sends the browser straight to the file after the same check and record', async () => {
    const response = await call('?redirect=1&format=pdf')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(SIGNED)
    expect(getDocumentDownload).toHaveBeenCalledWith(expect.anything(), 'doc-1', { format: 'pdf' })
  })
})
