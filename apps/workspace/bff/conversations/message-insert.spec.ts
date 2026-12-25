/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({ findMessageInConversation: vi.fn() }))
vi.mock('@/lib/mentions/service', () => ({ applyMessageMentions: vi.fn(), threadIsAwaitingHuman: vi.fn() }))

import { buildMessageRow, type CreateMessageInput } from './message-insert'

const NOW = Date.UTC(2026, 11, 1, 10, 0, 0)
const MINUTE = 60_000
const at = (minutes: number): string => new Date(NOW + minutes * MINUTE).toISOString()

const storedAt = (times: Pick<CreateMessageInput, 'createdAt' | 'sentAt'>): string =>
  buildMessageRow('s_1', { input: { id: 'm1', role: 'user', content: 'Frage', ...times }, addressees: null, createdRequests: 0 }, 'user_me')
    .createdAt.toISOString()

describe('the time a message is stored with', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    ['three minutes behind', -3],
    ['three minutes ahead', 3],
    ['right', 0],
  ])('is the server’s when the sender’s clock is %s', (_clock, skew) => {
    expect(storedAt({ createdAt: at(skew), sentAt: at(skew) })).toBe(at(0))
  })

  it('stays the time of writing for a message that waited in the browser for its connection', () => {
    expect(storedAt({ createdAt: at(-20), sentAt: at(0) })).toBe(at(-20))
    expect(storedAt({ createdAt: at(-23), sentAt: at(-3) })).toBe(at(-20))
  })

  it('is never later than now, whatever the sender says', () => {
    expect(storedAt({ createdAt: at(3) })).toBe(at(0))
    expect(storedAt({ createdAt: at(8 * 60) })).toBe(at(0))
    expect(storedAt({ createdAt: at(5), sentAt: at(0) })).toBe(at(0))
  })

  it('is now without a time that can be read, and as said when the sender names no clock', () => {
    expect(storedAt({})).toBe(at(0))
    expect(storedAt({ createdAt: 'gestern' })).toBe(at(0))
    expect(storedAt({ createdAt: at(-1) })).toBe(at(-1))
  })
})
