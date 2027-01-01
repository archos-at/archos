import { renderHook } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import type { FileItem } from '../file-types'
import { useCompareParam } from './use-compare-param'

let replace: MockInstance<History['replaceState']>
let search = new URLSearchParams()
vi.mock('next/navigation', () => ({
  usePathname: () => '/app/projects/p1/files',
  useSearchParams: () => search,
}))

const openRevisionCompare = vi.fn()
vi.mock('../components/revision-compare', () => ({
  useRevisionCompare: () => ({ openRevisionCompare, compareElement: null }),
}))

const row = (id: string, filename: string): FileItem =>
  ({
    id,
    filename,
    displayName: null,
    status: 'completed',
    folderId: null,
    createdAt: '2026-01-01T00:00:00Z',
  }) as FileItem

const NEWER = row('doc-b', 'Grundriss EG Index C.pdf')
const OLDER = row('doc-a', 'Grundriss EG Index B.pdf')

describe('useCompareParam', () => {
  beforeEach(() => {
    replace = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {})
    openRevisionCompare.mockReset()
  })
  afterEach(() => replace.mockRestore())

  it('opens the comparison the link asks for, older against newer, and drops the parameter', () => {
    search = new URLSearchParams('doc=doc-b&compare=doc-a&folder=f1')
    renderHook(() => useCompareParam([NEWER, OLDER]))
    expect(openRevisionCompare).toHaveBeenCalledWith(
      { id: 'doc-a', filename: 'Grundriss EG Index B.pdf' },
      { id: 'doc-b', filename: 'Grundriss EG Index C.pdf' }
    )
    expect(replace).toHaveBeenCalledWith(null, '', '/app/projects/p1/files?doc=doc-b&folder=f1')
  })

  it('cleans the address within the same effect, so the history step the comparison takes lies above a clean entry', () => {
    search = new URLSearchParams('doc=doc-b&compare=doc-a')
    renderHook(() => {
      useCompareParam([NEWER, OLDER])
      useEffect(() => expect(replace).toHaveBeenCalledOnce())
    })
  })

  it('waits for the rows, then opens once', () => {
    search = new URLSearchParams('doc=doc-b&compare=doc-a')
    const { rerender } = renderHook(({ files }) => useCompareParam(files), {
      initialProps: { files: [] as FileItem[] },
    })
    expect(openRevisionCompare).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    rerender({ files: [NEWER, OLDER] })
    rerender({ files: [NEWER, OLDER] })
    expect(openRevisionCompare).toHaveBeenCalledTimes(1)
  })

  it('drops the parameter without opening anything when the older document is not in the listing', () => {
    search = new URLSearchParams('doc=doc-b&compare=doc-gone')
    renderHook(() => useCompareParam([NEWER]))
    expect(openRevisionCompare).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith(null, '', '/app/projects/p1/files?doc=doc-b')
  })

  it('waits for the rest of the listing before concluding the older document is missing', () => {
    search = new URLSearchParams('doc=doc-b&compare=doc-a')
    const { rerender } = renderHook(({ files, complete }) => useCompareParam(files, complete), {
      initialProps: { files: [NEWER] as FileItem[], complete: false },
    })
    expect(replace).not.toHaveBeenCalled()
    rerender({ files: [NEWER, OLDER], complete: true })
    expect(openRevisionCompare).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith(null, '', '/app/projects/p1/files?doc=doc-b')
  })
})
