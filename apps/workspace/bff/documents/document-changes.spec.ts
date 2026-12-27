import { renderHook, act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  changeDocuments,
  notifyDocumentsChanged,
  onDocumentsChanged,
  useDocumentsGeneration,
} from './document-changes'

describe('document change notifications', () => {
  it('stops telling one that unsubscribed', () => {
    const listener = vi.fn()
    onDocumentsChanged(listener)()

    notifyDocumentsChanged()

    expect(listener).not.toHaveBeenCalled()
  })

  it('a listener that unsubscribes itself does not make the next one miss out', () => {
    const calls: string[] = []
    const off = onDocumentsChanged(() => {
      calls.push('first')
      off()
    })
    const offSecond = onDocumentsChanged(() => calls.push('second'))

    notifyDocumentsChanged()

    expect(calls).toEqual(['first', 'second'])
    offSecond()
  })

  it('one throwing listener does not stop the rest being told', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const after = vi.fn()
    const offBad = onDocumentsChanged(() => {
      throw new Error('boom')
    })
    const offAfter = onDocumentsChanged(after)

    notifyDocumentsChanged()

    expect(after).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalled()
    offBad()
    offAfter()
    warn.mockRestore()
  })

  it('a subscriber that reloads on the bump sees the CLEARED cache, never the stale one', () => {
    let cache: string | null = 'stale listing'
    const off = onDocumentsChanged(() => {
      cache = null
    })

    const seen: (string | null)[] = []
    const { result } = renderHook(() => {
      const generation = useDocumentsGeneration()
      seen[generation] = cache
      return generation
    })
    const before = result.current

    act(() => notifyDocumentsChanged())

    expect(result.current).toBe(before + 1)
    expect(seen[result.current]).toBeNull()
    off()
  })
})

describe('a request that changes a document', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    [200, 1],
    [404, 1],
    [409, 0],
    [500, 0],
  ])('answered %i tells the surfaces that remember the document %i times', async (status, told) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })))
    const listener = vi.fn()
    const off = onDocumentsChanged(listener)

    const response = await changeDocuments('/api/documents/d1', { method: 'DELETE' })

    expect(response.status).toBe(status)
    expect(listener).toHaveBeenCalledTimes(told)
    off()
  })
})
