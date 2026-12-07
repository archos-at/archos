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
vi.mock('@/lib/personal-memory/service', () => ({
  editPersonalMemoryItem: vi.fn(),
  removePersonalMemoryItem: vi.fn(),
}))
import { editPersonalMemoryItem, removePersonalMemoryItem } from '@/lib/personal-memory/service'
import { DELETE, PATCH } from './route'

const OWNER = { organizationId: 'org_1', userId: 'user_1' }
const NOTE_ID = '11111111-1111-4111-8111-111111111111'
const NOTE = { id: NOTE_ID, kind: 'preference', content: 'Answers in short paragraphs.', pinned: true }

const contextFor = (itemId: string) => ({ params: Promise.resolve({ itemId }) })

function patch(itemId: string, body: unknown) {
  return PATCH(
    new Request(`https://grid.test/api/user/memory/${itemId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    contextFor(itemId)
  )
}

function remove(itemId: string) {
  return DELETE(new Request(`https://grid.test/api/user/memory/${itemId}`, { method: 'DELETE' }), contextFor(itemId))
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('PATCH /api/user/memory/[itemId]', () => {
  it('edits the caller’s own note and answers it', async () => {
    vi.mocked(editPersonalMemoryItem).mockResolvedValue(NOTE as never)

    const response = await patch(NOTE_ID, { pinned: true })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ item: NOTE })
    expect(editPersonalMemoryItem).toHaveBeenCalledWith(OWNER, NOTE_ID, { pinned: true })
  })
})

describe('DELETE /api/user/memory/[itemId]', () => {
  it('removes the caller’s own note and answers 204', async () => {
    vi.mocked(removePersonalMemoryItem).mockResolvedValue(true)

    const response = await remove(NOTE_ID)

    expect(response.status).toBe(204)
    expect(removePersonalMemoryItem).toHaveBeenCalledWith(OWNER, NOTE_ID)
  })
})
