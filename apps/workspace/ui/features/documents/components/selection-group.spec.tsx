import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@/test-utils'
import type { DocumentSelection } from '../hooks/use-document-selection'
import { outsideOf, useSelectionGroup } from './selection-group'
import type { SelectionKey } from '../lib/selection-key'

const selection = (ids: SelectionKey[], set = vi.fn()): DocumentSelection => ({
  active: true,
  selectedKeys: new Set(ids),
  start: vi.fn(),
  toggle: vi.fn(),
  set,
  replace: vi.fn(),
  exit: vi.fn(),
})

const options = (overrides: Partial<Parameters<typeof useSelectionGroup>[0]>) => ({
  selection: selection([]),
  pickable: ['document:a', 'folder:b'] as SelectionKey[],
  destinations: [],
  currentFolderId: null,
  dropInFolder: vi.fn(async () => undefined),
  moveItems: vi.fn(async () => 0),
  reloadSummary: vi.fn(),
  scope: 'files' as const,
  binMany: vi.fn(async () => undefined),
  ...overrides,
})

describe('useSelectionGroup', () => {
  it('selects all at once when every page is in', () => {
    const set = vi.fn()
    const { result } = renderHook(() => useSelectionGroup(options({ selection: selection(['document:a'], set) })))
    act(() => result.current.selectAll())
    expect(set).toHaveBeenCalledWith(['document:a', 'folder:b'])
  })

  it('reads the pages still out before selecting all, so „Alle“ means the whole folder', () => {
    const set = vi.fn()
    const loadMore = vi.fn()
    const chosen = selection(['document:a'], set)
    const { result, rerender } = renderHook(
      ({ more, pickable }) => useSelectionGroup(options({ selection: chosen, pickable, more })),
      { initialProps: { more: { hasMore: true, isLoadingMore: false, moreError: false, loadMore }, pickable: ['document:a', 'folder:b'] as SelectionKey[] } }
    )
    act(() => result.current.selectAll())
    expect(loadMore).toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
    expect(result.current.selectingAll).toBe(true)

    rerender({ more: { hasMore: false, isLoadingMore: false, moreError: false, loadMore }, pickable: ['document:a', 'folder:b', 'document:c'] as SelectionKey[] })
    expect(set).toHaveBeenLastCalledWith(['document:a', 'folder:b', 'document:c'])
    expect(result.current.selectingAll).toBe(false)
  })

  it('drops files that left the level from the selection', () => {
    const set = vi.fn()
    renderHook(() => useSelectionGroup(options({ selection: selection(['document:a', 'folder:gone'], set) })))
    expect(set).toHaveBeenCalledWith(['document:a'])
  })

  it('drops a mixed selection as one set of keys and ends the selection', async () => {
    const dropInFolder = vi.fn(async () => undefined)
    const exit = vi.fn()
    const chosen = { ...selection(['document:a', 'folder:b']), exit }
    const { result } = renderHook(() => useSelectionGroup(options({ selection: chosen, dropInFolder })))
    expect(result.current.dragGroup.keysWith('folder:b')).toEqual(['document:a', 'folder:b'])
    expect(result.current.dragGroup.keysWith('document:x')).toEqual(['document:x'])
    await act(async () => result.current.dropDocumentsInFolder(['document:a', 'folder:b'], 'target'))
    expect(exit).toHaveBeenCalled()
    expect(dropInFolder).toHaveBeenCalledWith(['document:a', 'folder:b'], 'target')
  })

  it('offers no selected folder, and nothing below one, as where to move the selection', () => {
    const folder = (id: string, parentId: string | null) => ({ folder: { id, name: id, parentId }, label: id })
    const all = [folder('b', null), folder('b1', 'b'), folder('b11', 'b1'), folder('c', null)]
    expect(outsideOf(all, ['b']).map(({ folder }) => folder.id)).toEqual(['c'])
    expect(outsideOf(all, [])).toBe(all)
  })
})
