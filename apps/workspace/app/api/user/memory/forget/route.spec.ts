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
vi.mock('@/lib/personal-memory/service', () => ({ forgetPersonalMemoryItem: vi.fn() }))

import { forgetPersonalMemoryItem } from '@/lib/personal-memory/service'
import { POST } from './route'

const OWNER = { organizationId: 'org_1', userId: 'user_1' }

function forget(body: unknown) {
  return POST(
    new Request('https://grid.test/api/user/memory/forget', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/user/memory/forget', () => {
  it('forgets the quoted note of the session’s person and answers what it did', async () => {
    vi.mocked(forgetPersonalMemoryItem).mockResolvedValue({ removedId: 'note-1', refused: null })

    const response = await forget({ content: '  Answers in short paragraphs. ' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ removedId: 'note-1', refused: null })
    expect(forgetPersonalMemoryItem).toHaveBeenCalledWith(OWNER, 'Answers in short paragraphs.')
  })

  it('answers why nothing went: no note says it, or the person wrote or pinned it themself', async () => {
    vi.mocked(forgetPersonalMemoryItem).mockResolvedValue({ removedId: null, refused: 'curated' })

    expect(await (await forget({ content: 'Answers in short paragraphs.' })).json()).toEqual({ removedId: null, refused: 'curated' })
  })

  it('takes nothing but the quote: no owner from the body, no empty quote', async () => {
    vi.mocked(forgetPersonalMemoryItem).mockResolvedValue({ removedId: null, refused: 'not_found' })

    await forget({ content: 'x', userId: 'user_2' })

    expect(forgetPersonalMemoryItem).toHaveBeenCalledWith(OWNER, 'x')
    expect((await forget({ content: '   ' })).status).toBe(400)
  })
})
