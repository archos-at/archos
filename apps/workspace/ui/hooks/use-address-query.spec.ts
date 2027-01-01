import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { ADDRESS_QUERY_SETTLE_MS, useAddressQuery } from './use-address-query'

let params = new URLSearchParams()
vi.mock('next/navigation', () => ({ useSearchParams: () => params }))

const at = (address: string): void => {
  window.history.replaceState(null, '', address)
  params = new URLSearchParams(window.location.search)
}
const settle = (): void => act(() => void vi.advanceTimersByTime(ADDRESS_QUERY_SETTLE_MS))

describe('useAddressQuery', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    at('/')
  })

  it('starts with the words in the address', () => {
    at('/files?q=stiege')
    expect(renderHook(() => useAddressQuery()).result.current[0]).toBe('stiege')
  })

  it('writes the settled words beside what the address already says, and takes them out again', () => {
    at('/files?folder=f1')
    const { result, rerender } = renderHook(() => useAddressQuery())
    act(() => result.current[1]('Stiege '))
    expect(window.location.search).toBe('?folder=f1')
    settle()
    expect(window.location.search).toBe('?folder=f1&q=Stiege')

    params = new URLSearchParams(window.location.search)
    rerender()
    act(() => result.current[1](''))
    settle()
    expect(window.location.search).toBe('?folder=f1')
  })

  it('leaves the next page alone when the person goes on before the words settle', () => {
    at('/files')
    const { result, unmount } = renderHook(() => useAddressQuery())
    act(() => result.current[1]('stiege'))
    unmount()
    at('/inbox')
    settle()
    expect(window.location.search).toBe('')
  })
})
