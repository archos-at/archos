import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useBimModelSource } from './use-bim-model-source'

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({ ok: true, json: async () => ({ url: `${url}#file` }) }))
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useBimModelSource', () => {
  it("never answers a newly asked model with the previous model's file", async () => {
    const seen: Array<[string, string | null]> = []
    const { result, rerender } = renderHook(
      ({ id }) => {
        const source = useBimModelSource(id, true)
        seen.push([id, source.data])
        return source
      },
      { initialProps: { id: 'a' } }
    )
    await waitFor(() => expect(result.current.data).toBe('/api/bim/models/a/source#file'))

    rerender({ id: 'b' })
    expect(seen.filter(([id, data]) => id === 'b' && data?.includes('/a/'))).toEqual([])
    await waitFor(() => expect(result.current.data).toBe('/api/bim/models/b/source#file'))
  })
})
