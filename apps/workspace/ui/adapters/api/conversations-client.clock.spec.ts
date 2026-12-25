import { afterEach, describe, expect, it, vi } from 'vitest'
import { conversationsClient } from './conversations-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a message that waited for its connection', () => {
  it('goes out with the clock it was written by, read at the moment it is sent', async () => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ id: 'm1' }))
    vi.stubGlobal('fetch', fetched)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T10:20:00.000Z'))

    await conversationsClient.createMessage('s_1', { id: 'm1', role: 'user', content: 'Frage', createdAt: '2026-12-01T10:00:00.000Z' })

    expect(JSON.parse(String(fetched.mock.calls[0]?.[1].body))).toMatchObject({
      createdAt: '2026-12-01T10:00:00.000Z',
      sentAt: '2026-12-01T10:20:00.000Z',
    })
  })
})
