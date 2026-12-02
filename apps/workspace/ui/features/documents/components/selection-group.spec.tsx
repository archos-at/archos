import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@/test-utils'
import type { DocumentSelection } from '../hooks/use-document-selection'
import { useSelectionGroup } from './selection-group'

const selection = (ids: string[], set = vi.fn()): DocumentSelection => ({
  active: true,
  selectedIds: new Set(ids),
  start: vi.fn(),
  toggle: vi.fn(),
  set,
  replace: vi.fn(),
  exit: vi.fn(),
})

const options = (overrides: Partial<Parameters<typeof useSelectionGroup>[0]>) => ({
  selection: selection([]),
  pickable: ['a', 'b'],
  destinations: [],
  currentFolderId: null,
  dropInFolder: vi.fn(async () => undefined),
  moveMany: vi.fn(async () => 0),
  reloadSummary: vi.fn(),
  scope: 'files' as const,
  binMany: vi.fn(async () => undefined),
  ...overrides,
})

describe('useSelectionGroup', () => {
  it('selects all at once when every page is in', () => {
    const set = vi.fn()
    const { result } = renderHook(() => useSelectionGroup(options({ selection: selection(['a'], set) })))
    act(() => result.current.selectAll())
    expect(set).toHaveBeenCalledWith(['a', 'b'])
  })

  it('reads the pages still out before selecting all, so „Alle“ means the whole folder', () => {
    const set = vi.fn()
    const loadMore = vi.fn()
    const chosen = selection(['a'], set)
    const { result, rerender } = renderHook(
      ({ more, pickable }) => useSelectionGroup(options({ selection: chosen, pickable, more })),
      { initialProps: { more: { hasMore: true, isLoadingMore: false, moreError: false, loadMore }, pickable: ['a', 'b'] } }
    )
    act(() => result.current.selectAll())
    expect(loadMore).toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
    expect(result.current.selectingAll).toBe(true)

    rerender({ more: { hasMore: false, isLoadingMore: false, moreError: false, loadMore }, pickable: ['a', 'b', 'c'] })
    expect(set).toHaveBeenLastCalledWith(['a', 'b', 'c'])
    expect(result.current.selectingAll).toBe(false)
  })

  it('drops files that left the level from the selection', () => {
    const set = vi.fn()
    renderHook(() => useSelectionGroup(options({ selection: selection(['a', 'gone'], set) })))
    expect(set).toHaveBeenCalledWith(['a'])
  })
})
