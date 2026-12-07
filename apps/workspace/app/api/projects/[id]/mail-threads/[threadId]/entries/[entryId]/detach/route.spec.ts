/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConflictError } from '@/lib/api/errors'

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

vi.mock('@/lib/mail-thread/detach', () => ({ detachMailThreadEntry: vi.fn() }))

import { detachMailThreadEntry } from '@/lib/mail-thread/detach'
import { POST } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const THREAD = '4e5f6a7b-8c9d-4e0f-8a1b-2c3d4e5f6a7b'
const ENTRY = '7c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f'
const post = (body: unknown) =>
  POST(
    new Request('http://localhost/x', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
    {
      params: Promise.resolve({ id: PROJECT, threadId: THREAD, entryId: ENTRY }),
    }
  )

describe('/api/projects/[id]/mail-threads/[threadId]/entries/[entryId]/detach', () => {
  beforeEach(() => vi.clearAllMocks())

  it('answers the service’s refusal as a 409 with its reason', async () => {
    vi.mocked(detachMailThreadEntry).mockRejectedValueOnce(
      new ConflictError('only message', { reason: 'last_entry' })
    )
    const res = await post({ target: { action: 'create', name: 'Stellplatz' } })
    expect(res.status).toBe(409)
    expect((await res.json()).details).toMatchObject({ reason: 'last_entry' })
  })
})
