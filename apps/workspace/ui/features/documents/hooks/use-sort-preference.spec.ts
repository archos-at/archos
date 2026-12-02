import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_FILE_SORT } from '../lib/file-sort'
import { storedSortOf, useSortPreference } from './use-sort-preference'

describe('the explorer remembers how its files are sorted, as Finder does', () => {
  afterEach(() => window.localStorage.clear())

  it('starts with the newest first when nothing was chosen', () => {
    const { result } = renderHook(() => useSortPreference())
    expect(result.current[0]).toEqual(DEFAULT_FILE_SORT)
  })

  it('keeps a chosen order for the next visit', () => {
    const first = renderHook(() => useSortPreference())
    act(() => first.result.current[1]({ key: 'name', direction: 'asc' }))
    first.unmount()
    const next = renderHook(() => useSortPreference())
    expect(next.result.current[0]).toEqual({ key: 'name', direction: 'asc' })
  })

  it('never remembers the relevance order of a search, nor a value it cannot read', () => {
    expect(storedSortOf('relevance:desc')).toBeNull()
    expect(storedSortOf('name:sideways')).toBeNull()
    expect(storedSortOf('size:desc')).toEqual({ key: 'size', direction: 'desc' })
    const { result } = renderHook(() => useSortPreference())
    act(() => result.current[1]({ key: 'relevance', direction: 'desc' }))
    expect(window.localStorage.getItem('files.sort')).toBeNull()
  })
})
