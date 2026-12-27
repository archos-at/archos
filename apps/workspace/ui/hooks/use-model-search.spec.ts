import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { useModelSearch } from './use-model-search'

type Answer = (response: Response) => void

function heldRequests(): Map<string, Answer> {
  const waiting = new Map<string, Answer>()
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => new Promise<Response>((resolve) => waiting.set(new URL(url, 'http://x').searchParams.get('q')!, resolve)))
  )
  return waiting
}

const listing = (...ids: string[]) => Response.json({ models: ids.map((id) => ({ id })) })

afterEach(() => vi.unstubAllGlobals())

describe('useModelSearch', () => {
  test.each([
    ['list', () => listing('vendor/a', 'vendor/claude')],
    ['failure', () => new Response(null, { status: 500 })],
  ])('keeps the answer to what is typed when an older %s arrives after it', async (_kind, late) => {
    const waiting = heldRequests()
    const { result } = renderHook(() => useModelSearch<{ id: string }>('/api/models', 'small'))

    act(() => result.current.onQueryChange('claude'))
    await waitFor(() => expect(waiting.has('claude')).toBe(true))
    await act(async () => waiting.get('claude')!(listing('vendor/claude')))
    await act(async () => waiting.get('')!(late()))

    expect(result.current.models).toEqual([{ id: 'vendor/claude' }])
    expect(result.current.failure).toBeNull()
    expect(result.current.loading).toBe(false)
  })

  test('names an unreadable zero-retention list apart from any other failure', async () => {
    const waiting = heldRequests()
    const { result } = renderHook(() => useModelSearch<{ id: string }>('/api/models', 'small'))

    await act(async () =>
      waiting.get('')!(Response.json({ details: { reason: 'zdr_list_unavailable' } }, { status: 503 }))
    )

    expect(result.current).toMatchObject({ models: null, failure: 'zdr_list_unavailable', loading: false })
  })
})
