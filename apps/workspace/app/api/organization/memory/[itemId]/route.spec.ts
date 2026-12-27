/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    role: 'member',
    permissions: [],
  }),
}))
vi.mock('@/lib/projects/memory-service', () => ({
  updateProjectMemoryItem: vi.fn(),
  deleteProjectMemoryItem: vi.fn(),
}))
vi.mock('@/lib/projects/office-memory-topics', () => ({
  withOfficeTopic: vi.fn(async (_organizationId: string, input: unknown) => input),
}))

import { BadRequestError } from '@/lib/api/errors'
import { updateProjectMemoryItem } from '@/lib/projects/memory-service'
import { withOfficeTopic } from '@/lib/projects/office-memory-topics'
import { PATCH } from './route'

const ITEM = '11111111-1111-4111-8111-111111111111'

function patch(body: unknown) {
  return PATCH(
    new Request(`https://grid.test/api/organization/memory/${ITEM}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ itemId: ITEM }) }
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('PATCH /api/organization/memory/[itemId]', () => {
  it('answers 400 for a topic longer than the bound', async () => {
    vi.mocked(withOfficeTopic).mockRejectedValueOnce(new BadRequestError('A topic is at most 40 characters.'))

    expect((await patch({ topic: 'x'.repeat(41) })).status).toBe(400)
    expect(updateProjectMemoryItem).not.toHaveBeenCalled()
  })
})
