import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useProjectFacts } from './use-project-facts'

afterEach(() => vi.unstubAllGlobals())

describe('the facts of a project', () => {
  it('are read again by the next answer after a read that failed', async () => {
    const fetchMock = vi.fn(async () => new Response('nope', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)
    const first = renderHook(() => useProjectFacts('project-facts-retry'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    first.unmount()

    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ profile: {} }), { status: 200 }))
    const second = renderHook(() => useProjectFacts('project-facts-retry'))

    await waitFor(() => expect(second.result.current).not.toBeNull())
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
