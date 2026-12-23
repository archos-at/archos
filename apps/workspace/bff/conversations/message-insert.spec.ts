import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/mentions/service', () => ({ applyMessageMentions: vi.fn(), threadIsAwaitingHuman: vi.fn() }))
vi.mock('./repository', () => ({ findMessageInConversation: vi.fn() }))

import { buildMessageRow } from './message-insert'

const HOUR = 3_600_000
const storedAt = (createdAt?: string): number =>
  buildMessageRow('c1', { input: { id: 'm1', role: 'user', content: 'x', createdAt }, addressees: null, createdRequests: 0 }, 'u1').createdAt.getTime()

describe('the time of a message', () => {
  it('is never later than now, whatever the clock of the computer says', () => {
    expect(storedAt(new Date(Date.now() + 8 * HOUR).toISOString())).toBeLessThanOrEqual(Date.now())
  })

  it('is the one it was written at when it arrives late, and now when nobody says', () => {
    const earlier = new Date(Date.now() - HOUR)
    expect(storedAt(earlier.toISOString())).toBe(earlier.getTime())
    expect(Math.abs(storedAt() - Date.now())).toBeLessThan(5_000)
  })
})
