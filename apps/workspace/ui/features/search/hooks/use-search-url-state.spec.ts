import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SEARCH_TEXT_DEBOUNCE_MS, useSearchUrlState } from './use-search-url-state'

let entries: string[] = ['']
const queryOf = (href: string): string => href.split('?')[1] ?? ''
const router = {
  push: (href: string) => {
    entries = [...entries, queryOf(href)]
  },
  replace: (href: string) => {
    entries = [...entries.slice(0, -1), queryOf(href)]
  },
}
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/app/search',
  useSearchParams: () => new URLSearchParams(entries.at(-1)),
}))

const debounced = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, SEARCH_TEXT_DEBOUNCE_MS + 50)))

describe('the search field and the browser’s Back', () => {
  beforeEach(() => {
    entries = ['']
  })

  it('goes back to the typed text after a suggestion was taken', async () => {
    const { result, rerender } = renderHook(() => useSearchUrlState())
    act(() => result.current.setFieldValue('Fluchtwg'))
    await waitFor(() => expect(entries).toEqual(['q=Fluchtwg']))
    rerender()

    act(() => result.current.setState({ ...result.current.state, text: 'Fluchtweg' }))
    rerender()
    await debounced()
    expect(entries).toEqual(['q=Fluchtwg', 'q=Fluchtweg'])

    entries = entries.slice(0, -1)
    rerender()
    await debounced()
    rerender()
    expect(result.current.fieldValue).toBe('Fluchtwg')
    expect(entries).toEqual(['q=Fluchtwg'])
  })

  it('keeps what is typed on while the URL takes over the text before it', async () => {
    const { result, rerender } = renderHook(() => useSearchUrlState())
    act(() => result.current.setFieldValue('Flucht'))
    await waitFor(() => expect(entries).toEqual(['q=Flucht']))
    act(() => result.current.setFieldValue('Fluchtweg'))
    rerender()
    expect(result.current.state.text).toBe('Flucht')
    expect(result.current.fieldValue).toBe('Fluchtweg')
  })
})
