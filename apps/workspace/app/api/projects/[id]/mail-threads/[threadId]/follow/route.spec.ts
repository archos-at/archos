/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ForbiddenError } from '@/lib/api/errors'

const session = {
  userId: 'user_01JCX0R4D8M2W6YB3N5Q7T9V1A',
  organizationId: 'org_1',
  email: 'lena@example.test',
  role: 'member',
  permissions: [] as string[],
}

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockImplementation(async () => session),
  authzErrorResponse: vi.fn().mockReturnValue(null),
}))

vi.mock('@/lib/mail-thread/follows', () => ({ followMailThread: vi.fn(), unfollowMailThread: vi.fn() }))

import { followMailThread, unfollowMailThread } from '@/lib/mail-thread/follows'
import { DELETE, POST } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const THREAD = '4e5f6a7b-8c9d-4e0f-8a1b-2c3d4e5f6a7b'
const params = { params: Promise.resolve({ id: PROJECT, threadId: THREAD }) }
const post = (body?: string) =>
  POST(
    new Request('http://localhost/x', {
      method: 'POST',
      ...(body === undefined ? {} : { body, headers: { 'content-type': 'application/json' } }),
    }),
    params,
  )

describe('/api/projects/[id]/mail-threads/[threadId]/follow', () => {
  beforeEach(() => vi.clearAllMocks())

  it('POST refuses more than 60 days from now, or a key the wire does not know, before the service runs', async () => {
    expect((await post(JSON.stringify({ days: 61 }))).status).toBe(400)
    expect((await post(JSON.stringify({ days: 30, dailyCap: 50 }))).status).toBe(400)
    expect(followMailThread).not.toHaveBeenCalled()
  })

  it('DELETE answers the service’s refusal', async () => {
    vi.mocked(unfollowMailThread).mockRejectedValueOnce(new ForbiddenError('needs project:manage'))
    const res = await DELETE(new Request('http://localhost/x?userId=someone', { method: 'DELETE' }), params)
    expect(res.status).toBe(403)
  })
})
