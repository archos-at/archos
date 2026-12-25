import { act, renderHook } from '@/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import { useAskProject } from './use-ask-project'

const address = vi.hoisted(() => ({ pathname: '', push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: address.push }), usePathname: () => address.pathname }))

const CHAT = '/app/projects/p1/chat'
const asked = () => useChatStore.getState().composerPrefill

describe('a question asked from the setup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    address.pathname = CHAT
    useChatStore.setState({ composerPrefill: null })
  })

  it('is handed to the composer once, and only after the setup is closed', () => {
    const { result, rerender } = renderHook(({ open }) => useAskProject('p1', open), { initialProps: { open: true } })
    act(() => result.current('Was fehlt?'))
    expect(asked()).toBeNull()
    rerender({ open: false })
    expect(asked()).toEqual({ text: 'Was fehlt?', send: true })
    useChatStore.setState({ composerPrefill: null })
    rerender({ open: false })
    expect(asked()).toBeNull()
    expect(address.push).not.toHaveBeenCalled()
  })

  it('goes to the chat first from another page of the project', () => {
    address.pathname = '/app/projects/p1/files'
    const { result, rerender } = renderHook(({ open }) => useAskProject('p1', open), { initialProps: { open: false } })
    act(() => result.current('Was fehlt?'))
    expect(address.push).toHaveBeenCalledWith(CHAT)
    expect(asked()).toBeNull()
    address.pathname = CHAT
    rerender({ open: false })
    expect(asked()).toEqual({ text: 'Was fehlt?', send: true })
  })
})
