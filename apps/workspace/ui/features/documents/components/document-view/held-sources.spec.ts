import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { PageSource, SourceLoader } from '../revision-compare/types'
import { useHeldSources } from './held-sources'

function loader() {
  const destroyed: string[] = []
  const load = vi.fn<SourceLoader>(async (file) => ({
    pageCount: 1,
    pageSize: async () => ({ width: 100, height: 100 }),
    render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
    destroy: () => destroyed.push(file.id),
  }) as PageSource)
  return { load, destroyed }
}

describe('the sources the change cards draw from', () => {
  it('opens each document once for every card, and lets them go only when the list closes', async () => {
    const { load, destroyed } = loader()
    const { result, rerender } = renderHook(({ open }) => useHeldSources(load, open), { initialProps: { open: true } })

    const first = await result.current({ id: 'doc-older', filename: 'EG.pdf', versionId: 'v1' })
    first.destroy()
    const second = await result.current({ id: 'doc-older', filename: 'EG.pdf', versionId: 'v1' })
    await result.current({ id: 'doc-1', filename: 'EG.pdf' })

    expect(load).toHaveBeenCalledTimes(2)
    expect(second.pageCount).toBe(1)
    expect(destroyed).toEqual([])

    rerender({ open: false })
    await act(async () => {})
    expect(destroyed.sort()).toEqual(['doc-1', 'doc-older'])
  })
})
