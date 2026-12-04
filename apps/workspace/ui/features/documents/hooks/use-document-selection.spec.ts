import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useDocumentSelection } from './use-document-selection'

describe('useDocumentSelection', () => {
  it('starts off, and starting with a document picks that one', () => {
    const { result } = renderHook(() => useDocumentSelection())
    expect(result.current.active).toBe(false)
    expect(result.current.selectedKeys.size).toBe(0)

    act(() => result.current.start('document:a'))
    expect(result.current.active).toBe(true)
    expect([...result.current.selectedKeys]).toEqual(['document:a'])
  })

  it('is on at zero picks: starting without a document opens an empty selection', () => {
    const { result } = renderHook(() => useDocumentSelection())
    act(() => result.current.start())
    expect(result.current.active).toBe(true)
    expect(result.current.selectedKeys.size).toBe(0)
  })

  it('toggles a document in and out', () => {
    const { result } = renderHook(() => useDocumentSelection())
    act(() => result.current.start('document:a'))
    act(() => result.current.toggle('document:b'))
    expect([...result.current.selectedKeys].sort()).toEqual(['document:a', 'document:b'])
    act(() => result.current.toggle('document:a'))
    expect([...result.current.selectedKeys]).toEqual(['document:b'])
  })

  it('toggles a folder beside a file: the keys say which is which', () => {
    const { result } = renderHook(() => useDocumentSelection())
    act(() => result.current.start('document:a'))
    act(() => result.current.toggle('folder:a'))
    expect([...result.current.selectedKeys].sort()).toEqual(['document:a', 'folder:a'])
    act(() => result.current.toggle('folder:a'))
    expect([...result.current.selectedKeys]).toEqual(['document:a'])
  })

  it('picks exactly the keys it is given, folders with files', () => {
    const { result } = renderHook(() => useDocumentSelection())
    act(() => result.current.start('document:a'))
    act(() => result.current.set(['document:x', 'folder:y', 'document:z']))
    expect([...result.current.selectedKeys]).toEqual(['document:x', 'folder:y', 'document:z'])
  })

  it('does not enter the mode when a lasso or a range catches nothing, and leaves it when one empties it', () => {
    const { result } = renderHook(() => useDocumentSelection())
    act(() => result.current.replace([]))
    expect(result.current.active).toBe(false)
    act(() => result.current.replace(['document:a']))
    expect(result.current.active).toBe(true)
    act(() => result.current.replace([]))
    expect(result.current.active).toBe(false)
    expect(result.current.selectedKeys.size).toBe(0)
  })

  it('leaves the mode and forgets the picks', () => {
    const { result } = renderHook(() => useDocumentSelection())
    act(() => result.current.start('document:a'))
    act(() => result.current.exit())
    expect(result.current.active).toBe(false)
    expect(result.current.selectedKeys.size).toBe(0)
  })

  it('keeps its functions stable, so a memoised card is not re-rendered by an unrelated change', () => {
    const { result } = renderHook(() => useDocumentSelection())
    const { toggle, start, exit } = result.current
    act(() => result.current.toggle('document:a'))
    expect(result.current.toggle).toBe(toggle)
    expect(result.current.start).toBe(start)
    expect(result.current.exit).toBe(exit)
  })
})
