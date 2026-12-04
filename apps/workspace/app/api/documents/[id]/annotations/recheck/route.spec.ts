/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'test@grid.com',
    role: 'admin',
  }),
}))

vi.mock('@/lib/annotations/recheck', () => ({ recheckAnnotations: vi.fn() }))

import { recheckAnnotations } from '@/lib/annotations/recheck'
import { NotFoundError } from '@/lib/api/errors'
import { POST } from './route'

const OLDER = '2f1c6e0e-4f0a-4c53-9a3e-0f2b7d8f6a11'

const call = (body: unknown) =>
  POST(
    new Request('https://grid.test/api/documents/doc-c/annotations/recheck', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ id: 'doc-c' }) },
  )

describe('POST /api/documents/[id]/annotations/recheck', () => {
  beforeEach(() => vi.clearAllMocks())

  it('rechecks the older document’s open marks on the one in the path', async () => {
    const answer = { olderId: OLDER, olderName: 'EG_Index_B.pdf', newerId: 'doc-c', marks: [], withheld: false }
    vi.mocked(recheckAnnotations).mockResolvedValue(answer)

    const response = await call({ older: OLDER })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(answer)
    expect(recheckAnnotations).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }), 'doc-c', OLDER)
  })

  it.each([
    ['no older', {}],
    ['an older that is no id', { older: 'EG_Index_B.pdf' }],
    ['a field it does not take', { older: OLDER, page: 1 }],
  ])('rejects %s without calling the service', async (_name, body) => {
    expect((await call(body)).status).toBe(400)
    expect(recheckAnnotations).not.toHaveBeenCalled()
  })

  it('answers 404 for a document the reader may not see', async () => {
    vi.mocked(recheckAnnotations).mockRejectedValue(new NotFoundError())

    expect((await call({ older: OLDER })).status).toBe(404)
  })
})
