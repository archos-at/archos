import { act, renderHook } from '@/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import { useAskProject } from './use-ask-project'

const address = vi.hoisted(() => ({ pathname: '', push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: address.push }), usePathname: () => address.pathname }))

const CHAT = '/app/projects/p1/chat'
const send = vi.fn()

describe('a question asked from the setup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    address.pathname = CHAT
    useChatStore.setState({ chatSendFn: send })
  })

  it('is sent once, and only after the setup is closed', () => {
    const { result, rerender } = renderHook(({ open }) => useAskProject('p1', open), { initialProps: { open: true } })
    act(() => result.current('Was fehlt?'))
    expect(send).not.toHaveBeenCalled()
    rerender({ open: false })
    rerender({ open: false })
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('Was fehlt?')
    expect(address.push).not.toHaveBeenCalled()
  })

  it('goes to the chat first from another page of the project', () => {
    address.pathname = '/app/projects/p1/files'
    useChatStore.setState({ chatSendFn: null })
    const { result, rerender } = renderHook(({ open }) => useAskProject('p1', open), { initialProps: { open: false } })
    act(() => result.current('Was fehlt?'))
    expect(address.push).toHaveBeenCalledWith(CHAT)
    address.pathname = CHAT
    rerender({ open: false })
    expect(send).not.toHaveBeenCalled()
    act(() => useChatStore.setState({ chatSendFn: send }))
    expect(send).toHaveBeenCalledTimes(1)
  })
})
