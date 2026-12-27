import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useBimElementDetail } from './use-bim-element-detail'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ element: { globalId: 'g-w1' } }) })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('useBimElementDetail', () => {
  it('reads the selected element of the model', async () => {
    const { result } = renderHook(() => useBimElementDetail('m-1', 'g-w1'))
    await waitFor(() => expect(result.current.data?.globalId).toBe('g-w1'))
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/bim/models/m-1/query')
    expect(JSON.parse(init.body)).toEqual({ op: 'element', globalId: 'g-w1' })
  })

  it('reads nothing while no element is selected', () => {
    const { result } = renderHook(() => useBimElementDetail('m-1', null))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ data: null, isLoading: false, error: null })
  })
})
