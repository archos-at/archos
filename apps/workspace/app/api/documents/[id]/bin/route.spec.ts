/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({ userId: 'user-1', organizationId: 'org-1', email: 'a@example.test', role: 'member', permissions: [], featureFlags: null }),
}))
vi.mock('@/lib/projects/document-bin', () => ({ moveDocumentToBin: vi.fn(async () => ({ documentId: 'd-1' })) }))

import { moveDocumentToBin } from '@/lib/projects/document-bin'
import { POST } from './route'

const post = (body?: string) => POST(new NextRequest('http://localhost/api/documents/d-1/bin', { method: 'POST', body }), { params: Promise.resolve({ id: 'd-1' }) })

beforeEach(() => void vi.mocked(moveDocumentToBin).mockClear())

describe('POST /api/documents/[id]/bin', () => {
  it('bins the document as it is when nothing is said', async () => {
    expect((await post()).status).toBe(200)
    expect(moveDocumentToBin).toHaveBeenCalledWith(expect.anything(), 'd-1', expect.anything(), {})
  })

  it('bins it only as the caller read it when they say what that was', async () => {
    expect((await post(JSON.stringify({ ifMatch: 'hash-1' }))).status).toBe(200)
    expect(moveDocumentToBin).toHaveBeenCalledWith(expect.anything(), 'd-1', expect.anything(), { ifMatch: 'hash-1' })
  })

  it.each(['{', JSON.stringify({ ifMatch: '' }), JSON.stringify({ leaveSubpages: { replacedBy: null } })])('refuses %s', async (body) => {
    expect((await post(body)).status).toBe(400)
    expect(moveDocumentToBin).not.toHaveBeenCalled()
  })
})
