import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'

const hydrate = vi.hoisted(() => vi.fn<(conversationId: string) => Promise<void>>(async () => {}))
vi.mock('../store', () => ({
  useChatStore: { getState: () => ({ hydrateConversationMessages: hydrate }) },
}))

import { useCatchUpOnReturn } from './use-catch-up-on-return'

const setVisibility = (state: DocumentVisibilityState) =>
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })

const comeBack = () => {
  setVisibility('visible')
  document.dispatchEvent(new Event('visibilitychange'))
}

const restoredFromHistory = () => {
  const shown = new Event('pageshow')
  Object.defineProperty(shown, 'persisted', { value: true })
  window.dispatchEvent(shown)
}

beforeEach(() => hydrate.mockClear())
afterEach(() => {
  cleanup()
  setVisibility('visible')
})

describe('the open chat catches up with the server', () => {
  it('when the tab or app comes back, and not when it goes away', () => {
    renderHook(() => useCatchUpOnReturn('s_plan', null))

    setVisibility('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(hydrate).not.toHaveBeenCalled()

    comeBack()
    expect(hydrate).toHaveBeenCalledWith('s_plan')
  })

  it('when the browser shows the page again from its history', () => {
    renderHook(() => useCatchUpOnReturn('s_plan', null))

    restoredFromHistory()

    expect(hydrate).toHaveBeenCalledWith('s_plan')
  })

  it('when the document beside it is opened again, and not when it closes', () => {
    const { rerender } = renderHook(({ beside }) => useCatchUpOnReturn('s_plan', beside), {
      initialProps: { beside: 'doc_plan' as string | null },
    })
    expect(hydrate).not.toHaveBeenCalled()

    rerender({ beside: null })
    expect(hydrate).not.toHaveBeenCalled()

    rerender({ beside: 'doc_plan' })
    expect(hydrate).toHaveBeenCalledTimes(1)
    expect(hydrate).toHaveBeenCalledWith('s_plan')
  })

  it('only for the chat that is open, and not once none is', () => {
    const { rerender, unmount } = renderHook(({ id }) => useCatchUpOnReturn(id, null), {
      initialProps: { id: 's_plan' as string | null },
    })

    rerender({ id: 's_other' })
    comeBack()
    expect(hydrate.mock.calls).toEqual([['s_other']])

    rerender({ id: null })
    comeBack()
    unmount()
    comeBack()
    expect(hydrate).toHaveBeenCalledTimes(1)
  })
})
