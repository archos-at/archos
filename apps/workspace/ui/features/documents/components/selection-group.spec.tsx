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
  copyItems: vi.fn(async () => 0),
  reloadSummary: vi.fn(),
  binMany: vi.fn(async () => undefined),
  ...overrides,
})

describe('useSelectionGroup', () => {
  it('selects all at once when every page is in, and turns selection on to do it (Ctrl+A from rest)', () => {
    const replace = vi.fn()
    const { result } = renderHook(() => useSelectionGroup(options({ selection: { ...selection(['document:a']), replace } })))
    act(() => result.current.selectAll())
    expect(replace).toHaveBeenCalledWith(['document:a', 'folder:b'])
  })

  it('reads the pages still out before selecting all, so „Alle“ means the whole folder', () => {
    const set = vi.fn()
    const loadMore = vi.fn()
    const replace = vi.fn()
    const chosen = { ...selection(['document:a'], set), replace }
    const { result, rerender } = renderHook(
      ({ more, pickable }) => useSelectionGroup(options({ selection: chosen, pickable, more })),
      { initialProps: { more: { hasMore: true, isLoadingMore: false, moreError: false, loadMore }, pickable: ['document:a', 'folder:b'] as SelectionKey[] } }
    )
    act(() => result.current.selectAll())
    expect(loadMore).toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith(['document:a', 'folder:b'])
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

  it('drops a mixed selection as one move run, and ends the selection only once something moved', async () => {
    const exit = vi.fn()
    const moveItems = vi.fn(async () => 2)
    const chosen = { ...selection(['document:a', 'folder:b']), exit }
    const { result } = renderHook(() => useSelectionGroup(options({ selection: chosen, moveItems })))
    expect(result.current.dragGroup.keysWith('folder:b')).toEqual(['document:a', 'folder:b'])
    expect(result.current.dragGroup.keysWith('document:x')).toEqual(['document:x'])
    await act(async () => result.current.dropDocumentsInFolder(['document:a', 'folder:b'], 'target'))
    expect(moveItems).toHaveBeenCalledWith(['document:a', 'folder:b'], 'target')
    expect(exit).toHaveBeenCalled()
  })

  it('keeps the selection when the move run moved nothing, so the reader can try again', async () => {
    const exit = vi.fn()
    const chosen = { ...selection(['document:a', 'folder:b']), exit }
    const { result } = renderHook(() => useSelectionGroup(options({ selection: chosen, moveItems: vi.fn(async () => 0) })))
    await act(async () => result.current.dropDocumentsInFolder(['document:a', 'folder:b'], 'target'))
    expect(exit).not.toHaveBeenCalled()
  })

  it('offers a reader who may only read the ZIP and „clear“, never move or delete', () => {
    const { result } = renderHook(() =>
      useSelectionGroup(
        options({
          selection: selection(['document:a', 'folder:b']),
          destinations: [{ folder: { id: 'x', name: 'x', parentId: null }, label: 'x' }] as never,
          downloadZip: vi.fn(),
          mayChange: false,
        })
      )
    )
    const ids = (result.current.selectionMenu?.entries ?? []).flatMap((entry) => (entry.type === 'item' ? [entry.id] : []))
    expect(ids).toContain('selection-download-zip')
    expect(ids).toContain('selection-clear')
    expect(ids).not.toContain('selection-move')
    expect(ids.some((id) => id.includes('delete'))).toBe(false)
  })

  it('offers no selected folder, and nothing below one, as where to move the selection', () => {
    const folder = (id: string, parentId: string | null) => ({ folder: { id, name: id, parentId }, label: id })
    const all = [folder('b', null), folder('b1', 'b'), folder('b11', 'b1'), folder('c', null)]
    expect(outsideOf(all, ['b']).map(({ folder }) => folder.id)).toEqual(['c'])
    expect(outsideOf(all, [])).toBe(all)
  })

  it('cuts what is picked and pastes it into the folder one opens, once', async () => {
    const moveItems = vi.fn(async () => 2)
    const { result } = renderHook(() => useSelectionGroup(options({ moveItems })))
    expect(result.current.hasClipboard).toBe(false)
    act(() => result.current.cut(['document:a', 'folder:b']))
    expect(result.current.hasClipboard).toBe(true)
    await act(async () => {
      result.current.paste('target')
      await Promise.resolve()
    })
    expect(moveItems).toHaveBeenCalledWith(['document:a', 'folder:b'], 'target')
    expect(result.current.hasClipboard).toBe(false)
  })

  it('copies the files and folders picked with Ctrl+C into each folder one pastes in', async () => {
    const copyItems = vi.fn(async () => 1)
    const { result } = renderHook(() => useSelectionGroup(options({ copyItems })))
    act(() => result.current.copy(['document:a', 'folder:b']))
    expect(result.current.hasClipboard).toBe(true)
    await act(async () => {
      result.current.paste('first')
      await Promise.resolve()
    })
    await act(async () => {
      result.current.paste('second')
      await Promise.resolve()
    })
    expect(copyItems).toHaveBeenNthCalledWith(1, ['document:a', 'folder:b'], 'first')
    expect(copyItems).toHaveBeenNthCalledWith(2, ['document:a', 'folder:b'], 'second')
    expect(result.current.hasClipboard).toBe(true)
  })

  it('pastes a copied folder, even into itself: the run refuses that and says so', async () => {
    const copyItems = vi.fn(async () => 0)
    const { result } = renderHook(() => useSelectionGroup(options({ copyItems })))
    act(() => result.current.copy(['folder:b']))
    expect(result.current.hasClipboard).toBe(true)
    await act(async () => {
      result.current.paste('b')
      await Promise.resolve()
    })
    expect(copyItems).toHaveBeenCalledWith(['folder:b'], 'b')
  })

  it('copies a dropped selection when the drop says copy, and moves it otherwise', async () => {
    const copyItems = vi.fn(async () => 2)
    const moveItems = vi.fn(async () => 2)
    const { result } = renderHook(() => useSelectionGroup(options({ copyItems, moveItems })))
    await act(async () => {
      result.current.dropDocumentsInFolder(['document:a', 'document:c'], 'target', 'copy')
      await Promise.resolve()
    })
    expect(copyItems).toHaveBeenCalledWith(['document:a', 'document:c'], 'target')
    expect(moveItems).not.toHaveBeenCalled()
  })

  it('offers „Kopieren nach …“ on a selection with folders too, and names them as items', () => {
    const destinations = [
      { folder: { id: 'b', name: 'b', parentId: null }, label: 'b' },
      { folder: { id: 'b1', name: 'b1', parentId: 'b' }, label: 'b/b1' },
      { folder: { id: 'c', name: 'c', parentId: null }, label: 'c' },
    ]
    const files = renderHook(() => useSelectionGroup(options({ destinations, selection: selection(['document:a', 'document:c']) })))
    expect(files.result.current.selectionMenu?.entries.some((entry) => entry.type === 'item' && entry.id === 'selection-copy')).toBe(true)
    const copyItems = vi.fn(async () => 2)
    const mixed = renderHook(() => useSelectionGroup(options({ destinations, copyItems, selection: selection(['document:a', 'folder:b']) })))
    const entry = mixed.result.current.selectionMenu?.entries.find((item) => item.type === 'item' && item.id === 'selection-copy')
    expect(entry).toMatchObject({ label: 'Copy 2 items to …' })
    expect(mixed.result.current.openCopySheet).toBeDefined()
  })
})
