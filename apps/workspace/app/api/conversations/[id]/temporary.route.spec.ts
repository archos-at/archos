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
vi.mock('@/lib/conversations/service', () => ({
  deleteConversation: vi.fn(),
  getConversation: vi.fn(),
  updateConversationEngagement: vi.fn(),
  updateConversationTitle: vi.fn(),
}))
vi.mock('@/lib/conversations/temporary', () => ({ setConversationTemporary: vi.fn() }))

import { ForbiddenError } from '@/lib/api/errors'
import { updateConversationEngagement, updateConversationTitle } from '@/lib/conversations/service'
import { setConversationTemporary } from '@/lib/conversations/temporary'
import { PATCH } from './route'

const SESSION = expect.objectContaining({ userId: 'user_1', organizationId: 'org_1' })

function patch(body: unknown) {
  return PATCH(
    new Request('https://grid.test/api/conversations/s_1', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: 's_1' }) }
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(setConversationTemporary).mockImplementation(async (_session, id, temporary) => ({ id, temporary }) as never)
})

describe('PATCH /api/conversations/[id]', () => {
  it('writes the title and the engagement of one body, answering the row after both', async () => {
    vi.mocked(updateConversationEngagement).mockResolvedValue({ id: 's_1', title: 'Fire safety', engagementStored: 'mention' } as never)

    const response = await patch({ title: 'Fire safety', engagement: 'mention' })

    expect(await response.json()).toMatchObject({ title: 'Fire safety', engagementStored: 'mention' })
    expect(updateConversationTitle).toHaveBeenCalledWith(SESSION, 's_1', 'Fire safety')
    expect(updateConversationEngagement).toHaveBeenCalledWith(SESSION, 's_1', 'mention')
  })


  it('applies the flag and then the rename when a body carries both, answering the renamed row', async () => {
    vi.mocked(updateConversationTitle).mockResolvedValue({ id: 's_1', title: 'Fire safety', temporary: true } as never)

    const response = await patch({ temporary: true, title: 'Fire safety' })

    expect(await response.json()).toEqual({ id: 's_1', title: 'Fire safety', temporary: true })
    expect(setConversationTemporary).toHaveBeenCalledWith(SESSION, 's_1', true)
    expect(updateConversationTitle).toHaveBeenCalledWith(SESSION, 's_1', 'Fire safety')
  })

  it('changes nothing else when the caller may not switch the flag', async () => {
    vi.mocked(setConversationTemporary).mockRejectedValue(new ForbiddenError())

    const response = await patch({ temporary: true, title: 'Fire safety' })

    expect(response.status).toBe(403)
    expect(updateConversationTitle).not.toHaveBeenCalled()
  })

  it('leaves a rename alone: a body without the field never touches the flag', async () => {
    vi.mocked(updateConversationTitle).mockResolvedValue({ id: 's_1', title: 'Fire safety' } as never)

    await patch({ title: 'Fire safety' })

    expect(setConversationTemporary).not.toHaveBeenCalled()
  })
})
