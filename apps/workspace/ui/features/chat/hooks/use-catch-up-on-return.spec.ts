import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'

const hydrate = vi.hoisted(() => vi.fn<(conversationId: string) => Promise<void>>(async () => {}))
const chats = vi.hoisted(() => ({ list: [] as { id: string; shared?: boolean; messages: unknown[] }[] }))
const live = vi.hoisted(() => ({ say: (_event: unknown): void => {} }))
vi.mock('@/features/collaboration/hooks/use-live-events', () => ({
  useLiveEvents: ({ onEvent }: { onEvent: (event: unknown) => void }) => {
    live.say = onEvent
  },
}))
vi.mock('../store', () => ({
  useChatStore: { getState: () => ({ hydrateConversationMessages: hydrate, conversations: chats.list }) },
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

beforeEach(() => {
  hydrate.mockClear()
  chats.list = [
    { id: 's_plan', messages: [{ id: 'm1' }] },
    { id: 's_other', messages: [{ id: 'm2' }] },
  ]
})
afterEach(() => {
  cleanup()
  setVisibility('visible')
  vi.useRealTimers()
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

  it('not for a chat this browser shows no message of, which would flash loading, nor for a shared one', () => {
    chats.list = [
      { id: 's_empty', messages: [] },
      { id: 's_shared', shared: true, messages: [{ id: 'm3' }] },
    ]
    const { rerender } = renderHook(({ id }) => useCatchUpOnReturn(id, null), { initialProps: { id: 's_empty' } })
    comeBack()
    rerender({ id: 's_shared' })
    comeBack()

    expect(hydrate).not.toHaveBeenCalled()
  })

  it('at most once in thirty seconds for the same chat', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-11T10:00:00Z'))
    renderHook(() => useCatchUpOnReturn('s_plan', null))

    comeBack()
    vi.setSystemTime(new Date('2026-12-11T10:00:20Z'))
    comeBack()
    expect(hydrate).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date('2026-12-11T10:00:31Z'))
    comeBack()
    expect(hydrate).toHaveBeenCalledTimes(2)
  })

  it('when another window answered its question or got an answer, while this one stays in view', async () => {
    chats.list = [{ id: 's_plan', messages: [{ id: 'm1', messageType: 'prompt' }] }]
    renderHook(() => useCatchUpOnReturn('s_plan', null))

    live.say({ kind: 'conversation.message', conversationId: 's_plan', messageId: 'm1' })
    await vi.waitFor(() => expect(hydrate).toHaveBeenCalledTimes(1))
    live.say({ kind: 'conversation.message', conversationId: 's_plan', messageId: 'm2' })
    await vi.waitFor(() => expect(hydrate).toHaveBeenCalledTimes(2))
  })

  it('not for what this window wrote itself, nor for another chat', async () => {
    chats.list = [
      { id: 's_plan', messages: [{ id: 'm1', messageType: 'prompt', isPromptResponded: true }, { id: 'm2', messageType: 'agent_response' }] },
      { id: 's_other', messages: [{ id: 'm3' }] },
    ]
    renderHook(() => useCatchUpOnReturn('s_plan', null))

    live.say({ kind: 'conversation.message', conversationId: 's_plan', messageId: 'm1' })
    live.say({ kind: 'conversation.message', conversationId: 's_plan', messageId: 'm2' })
    live.say({ kind: 'conversation.message', conversationId: 's_other', messageId: 'm4' })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(hydrate).not.toHaveBeenCalled()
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
